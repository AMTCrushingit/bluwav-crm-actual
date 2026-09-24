import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

    const adminDb = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { autoRefreshToken: false, persistSession: false } })
    const userDb = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', { global: { headers: { Authorization: authHeader } } })

    const { data: { user }, error: authError } = await userDb.auth.getUser()
    if (authError || !user) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

    const { data: profile } = await adminDb.from('profiles').select('role,full_name').eq('id', user.id).single()
    if (!profile || !['manager', 'admin'].includes(profile.role)) return new Response(JSON.stringify({ error: 'Only managers can manage team members' }), { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

    const body = await req.json()
    const { action } = body

    // ── DELETE ──
    if (action === 'delete') {
      const { userId, reason } = body
      if (!userId || !reason?.trim()) return new Response(JSON.stringify({ error: 'userId and reason are required' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      const { data: removedProfile, error: profileError } = await adminDb.from('profiles').select('id,full_name,role,last_seen').eq('id', userId).single()
      if (profileError || !removedProfile) return new Response(JSON.stringify({ error: 'Team member profile not found' }), { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      const removedAt = new Date().toISOString()
      const { error: auditError } = await adminDb.from('audit_logs').insert({
        user_id: user.id,
        action: 'employee_removed',
        entity_type: 'employee',
        entity_id: userId,
        before: removedProfile,
        after: { reason: reason.trim(), removed_at: removedAt, removed_by: user.id },
        created_at: removedAt
      })
      if (auditError) return new Response(JSON.stringify({ error: `Removal record could not be saved: ${auditError.message}` }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      const { error: deleteError } = await adminDb.auth.admin.deleteUser(userId)
      if (deleteError) return new Response(JSON.stringify({ error: deleteError.message }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      await adminDb.from('profiles').delete().eq('id', userId)
      return new Response(JSON.stringify({ success: true }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    // ── INVITE ──
    const { email, full_name, role } = body
    if (!email || !full_name || !role) return new Response(JSON.stringify({ error: 'email, full_name and role are required' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

    // Clean up unconfirmed existing user
    const { data: existingUsers } = await adminDb.auth.admin.listUsers()
    const existing = existingUsers?.users?.find((u: any) => u.email === email)
    if (existing && !existing.email_confirmed_at) {
      await adminDb.auth.admin.deleteUser(existing.id)
      await adminDb.from('profiles').delete().eq('id', existing.id)
    } else if (existing && existing.email_confirmed_at) {
      return new Response(JSON.stringify({ error: 'This email is already registered and active. Ask them to sign in directly.' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    // Create user + generate invite link
    const tempPassword = crypto.randomUUID() + 'Aa1!'
    const { data: newUser, error: createError } = await adminDb.auth.admin.createUser({
      email, password: tempPassword, email_confirm: false,
      user_metadata: { full_name, role }
    })
    if (createError) return new Response(JSON.stringify({ error: createError.message }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

    const origin = req.headers.get('origin') || 'https://www.bluwavcrm.com'
    const { data: linkData, error: linkError } = await adminDb.auth.admin.generateLink({
      type: 'recovery', email,
      options: { redirectTo: `${origin}/reset-password.html` }
    })
    if (linkError) return new Response(JSON.stringify({ error: linkError.message }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

    const actionLink = linkData.properties?.action_link || ''
    let inviteLink = actionLink // fallback to full action link
    try {
      const actionUrl = new URL(actionLink)
      const tokenHash = actionUrl.searchParams.get('token_hash')
      const linkType = actionUrl.searchParams.get('type') || 'recovery'
      if (tokenHash && tokenHash !== 'null') {
        inviteLink = `${origin}/reset-password.html?token_hash=${tokenHash}&type=${linkType}`
      }
      // If token_hash is null, use the action_link directly (Supabase handles redirect)
    } catch(e) {
      inviteLink = actionLink
    }

    // Send via Resend
    const resendKey = Deno.env.get('RESEND_API_KEY') ?? ''
    const emailRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'BluWav CRM <noreply@bluwavgrowth.com>',
        to: [email],
        subject: `You've been invited to BluWav CRM`,
        html: `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:32px;background:#0A0E1A;color:#fff;border-radius:12px;">
          <h2 style="color:#00C8E0;margin-bottom:8px;">You've been invited to BluWav CRM</h2>
          <p style="color:#B0BAD0;">Hi ${full_name},</p>
          <p style="color:#B0BAD0;"><strong style="color:#fff;">${profile.full_name || 'Your manager'}</strong> has invited you to join the team as a <strong style="color:#fff;">${role}</strong>.</p>
          <p style="color:#B0BAD0;">Click the button below to set your password and access the platform:</p>
          <a href="${inviteLink}" style="display:inline-block;margin:24px 0;padding:14px 28px;background:#00C8E0;color:#0A0E1A;font-weight:700;border-radius:8px;text-decoration:none;font-size:15px;">Accept Invitation →</a>
          <p style="color:#6B7A99;font-size:13px;">This link expires in 24 hours. If you didn't expect this, ignore this email.</p>
          <hr style="border:none;border-top:1px solid #1E2A45;margin:24px 0;"/>
          <p style="color:#6B7A99;font-size:12px;">BluWav CRM — One Platform. Better Business.</p>
        </div>`
      })
    })

    if (!emailRes.ok) {
      const emailErr = await emailRes.json()
      return new Response(JSON.stringify({ error: `Email failed: ${JSON.stringify(emailErr)}` }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    await adminDb.from('profiles').upsert({ id: newUser.user.id, full_name, role, invited_by: user.id, invited_at: new Date().toISOString() })

    return new Response(JSON.stringify({ success: true }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }
})
