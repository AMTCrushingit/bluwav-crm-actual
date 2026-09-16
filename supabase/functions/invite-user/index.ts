import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    const adminDb = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      { auth: { autoRefreshToken: false, persistSession: false } }
    )

    const userDb = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } }
    )

    const { data: { user }, error: authError } = await userDb.auth.getUser()
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    const { data: profile } = await adminDb
      .from('profiles').select('role,full_name').eq('id', user.id).single()

    if (!profile || !['manager', 'admin'].includes(profile.role)) {
      return new Response(JSON.stringify({ error: 'Only managers can manage team members' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    const body = await req.json()
    const { action } = body

    // ── DELETE USER ──────────────────────────────────────────
    if (action === 'delete') {
      const { userId } = body
      if (!userId) {
        return new Response(JSON.stringify({ error: 'userId is required' }), {
          status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        })
      }
      await adminDb.from('profiles').delete().eq('id', userId)
      const { error: deleteError } = await adminDb.auth.admin.deleteUser(userId)
      if (deleteError) {
        return new Response(JSON.stringify({ error: deleteError.message }), {
          status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        })
      }
      return new Response(JSON.stringify({ success: true }), {
        status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // ── INVITE USER ──────────────────────────────────────────
    const { email, full_name, role } = body
    if (!email || !full_name || !role) {
      return new Response(JSON.stringify({ error: 'email, full_name and role are required' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // Clean up unconfirmed existing user
    const { data: existingUsers } = await adminDb.auth.admin.listUsers()
    const existing = existingUsers?.users?.find((u: any) => u.email === email)
    if (existing && !existing.email_confirmed_at) {
      await adminDb.auth.admin.deleteUser(existing.id)
      await adminDb.from('profiles').delete().eq('id', existing.id)
    } else if (existing && existing.email_confirmed_at) {
      return new Response(JSON.stringify({ error: 'This email is already registered and active.' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // Create user with a temp password
    const tempPassword = crypto.randomUUID() + 'Aa1!'
    const { data: newUser, error: createError } = await adminDb.auth.admin.createUser({
      email,
      password: tempPassword,
      email_confirm: false,
      user_metadata: { full_name, role }
    })

    if (createError) {
      return new Response(JSON.stringify({ error: createError.message }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // Generate password reset link (used as invite link)
    const origin = req.headers.get('origin') || 'https://bluwav-crm-staging.vercel.app'
    const { data: linkData, error: linkError } = await adminDb.auth.admin.generateLink({
      type: 'recovery',
      email,
      options: { redirectTo: `${origin}/reset-password.html` }
    })

    if (linkError) {
      return new Response(JSON.stringify({ error: linkError.message }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // Extract token_hash and type from action_link and build direct URL to reset-password.html
    const actionLink = linkData.properties?.action_link || ''
    const actionUrl = new URL(actionLink)
    const tokenHash = actionUrl.searchParams.get('token_hash')
    const linkType = actionUrl.searchParams.get('type') || 'recovery'
    const inviteLink = `${origin}/reset-password.html?token_hash=${tokenHash}&type=${linkType}`

    // Send email via Resend API directly
    const resendKey = Deno.env.get('RESEND_API_KEY') ?? ''
    const emailRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${resendKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: 'BluWav CRM <noreply@bluwavgrowth.com>',
        to: [email],
        subject: `You've been invited to BluWav CRM`,
        html: `
          <div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:32px;">
            <h2 style="color:#0A0E1A;">You've been invited to BluWav CRM</h2>
            <p>Hi ${full_name},</p>
            <p><strong>${profile.full_name || 'Your manager'}</strong> has invited you to join the team on BluWav CRM as a <strong>${role}</strong>.</p>
            <p>Click the button below to set your password and access the platform:</p>
            <a href="${inviteLink}" style="display:inline-block;margin:24px 0;padding:14px 28px;background:#00C8E0;color:#0A0E1A;font-weight:700;border-radius:8px;text-decoration:none;">Accept Invitation →</a>
            <p style="color:#666;font-size:13px;">This link expires in 24 hours. If you didn't expect this invitation, you can ignore this email.</p>
            <hr style="border:none;border-top:1px solid #eee;margin:24px 0;"/>
            <p style="color:#999;font-size:12px;">BluWav CRM — One Platform. Better Business.</p>
          </div>
        `
      })
    })

    if (!emailRes.ok) {
      const emailErr = await emailRes.json()
      return new Response(JSON.stringify({ error: `Email failed: ${emailErr.message || JSON.stringify(emailErr)}` }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // Save profile
    await adminDb.from('profiles').upsert({
      id: newUser.user.id,
      full_name,
      role,
      invited_by: user.id,
      invited_at: new Date().toISOString()
    })

    return new Response(JSON.stringify({ success: true }), {
      status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })

  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }
})
