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

    // Verify requesting user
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

    // Check role
    const { data: profile } = await adminDb
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single()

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

      // Delete profile first
      await adminDb.from('profiles').delete().eq('id', userId)

      // Delete from Supabase Auth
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

    // Check if email already exists in auth — if so, delete and re-invite
    const { data: existingUsers } = await adminDb.auth.admin.listUsers()
    const existing = existingUsers?.users?.find(u => u.email === email)
    
    if (existing && !existing.email_confirmed_at) {
      // User exists but never confirmed — delete and re-invite
      await adminDb.auth.admin.deleteUser(existing.id)
      await adminDb.from('profiles').delete().eq('id', existing.id)
    } else if (existing && existing.email_confirmed_at) {
      return new Response(JSON.stringify({ error: 'This email is already registered and active. Ask them to sign in directly.' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // Send invite
    const origin = req.headers.get('origin') || 'https://bluwav-crm-staging.vercel.app'
    const { data, error } = await adminDb.auth.admin.inviteUserByEmail(email, {
      redirectTo: `${origin}/reset-password.html`,
      data: { full_name, role }
    })

    if (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // Upsert profile
    await adminDb.from('profiles').upsert({
      id: data.user.id,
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
