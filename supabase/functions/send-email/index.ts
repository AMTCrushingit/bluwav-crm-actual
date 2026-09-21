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

    // Verify user is authenticated
    const userDb = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', { global: { headers: { Authorization: authHeader } } })
    const { data: { user }, error: authError } = await userDb.auth.getUser()
    if (authError || !user) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

    const { to, subject, message, sender_name } = await req.json()
    if (!to || !subject || !message) return new Response(JSON.stringify({ error: 'to, subject and message are required' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

    const resendKey = Deno.env.get('RESEND_API_KEY') ?? ''
    const fromName = sender_name || 'BluWav CRM'

    const emailRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: `${fromName} <info@bluwavgrowth.com>`,
        to: [to],
        reply_to: 'info@bluwavgrowth.com',
        subject,
        html: `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#1a1a1a;">
          ${message.replace(/\n/g,'<br/>')}
          <hr style="border:none;border-top:1px solid #eee;margin:24px 0;"/>
          <p style="font-size:12px;color:#999;">Sent via BluWav CRM — <a href="https://www.bluwavgrowth.com" style="color:#00C8E0;">bluwavgrowth.com</a></p>
        </div>`,
        text: message
      })
    })

    if (!emailRes.ok) {
      const err = await emailRes.json()
      return new Response(JSON.stringify({ error: err.message || 'Email failed' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    return new Response(JSON.stringify({ success: true }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }
})
