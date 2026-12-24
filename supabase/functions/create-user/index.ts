import { createClient } from "https://esm.sh/@supabase/supabase-js@2.119.2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  try {
    const { email, password, must_change_password } = await req.json();
    if (!email || !password) {
      return new Response(JSON.stringify({ error: "email and password required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")!)["default"]
    );

    // Aufrufer pruefen: JWT muss zu einem Praxis-Admin gehoeren
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace("Bearer ", "");
    const { data: { user: caller }, error: callerErr } = await admin.auth.getUser(token);
    if (callerErr || !caller) {
      return new Response(JSON.stringify({ error: "unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const { data: practice } = await admin
      .from("practice_settings")
      .select("id")
      .eq("admin_user_id", caller.id)
      .maybeSingle();
    if (!practice) {
      return new Response(JSON.stringify({ error: "forbidden: caller is not a practice admin" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // User serverseitig anlegen – Session des Aufrufers bleibt unberuehrt
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { must_change_password: !!must_change_password },
    });
    if (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    // Konto sofort der anlegenden Praxis zuordnen (seit 102): so entstehen keine
    // verwaisten Accounts, die sonst praxisuebergreifend sichtbar sein muessten
    if (data.user?.id) {
      const { error: invErr } = await admin
        .from("user_invitations")
        .upsert({ user_id: data.user.id, practice_id: practice.id }, { onConflict: "user_id,practice_id", ignoreDuplicates: true });
      if (invErr) console.error("user_invitations:", invErr.message);
    }
    return new Response(JSON.stringify({ user_id: data.user?.id || null, error: null }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: e.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
