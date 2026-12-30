import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import bcrypt from "npm:bcryptjs@2.4.3";

const cors = { "Access-Control-Allow-Origin": "https://indexbdo.vercel.app", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Content-Type": "application/json" };
const out = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: cors });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return out(405, { error: "Metode tidak diizinkan." });
  try {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return out(401, { error: "Sesi admin tidak ditemukan." });
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
    const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const caller = createClient(url, anon, { global: { headers: { Authorization: "Bearer " + token } } });
    const { data: auth, error: authError } = await caller.auth.getUser();
    if (authError || !auth.user) return out(401, { error: "Sesi tidak valid." });
    const admin = createClient(url, secret, { auth: { persistSession: false } });
    const { data: role } = await admin.from("profiles").select("role").eq("id", auth.user.id).maybeSingle();
    if (role?.role !== "admin") return out(403, { error: "Hanya admin." });

    const body = await req.json();
    const employeeId = String(body.employee_id || "");
    const pin = String(body.pin || "");
    let digits = String(body.phone || "").replace(/\D/g, "");
    if (digits.startsWith("0")) digits = "62" + digits.slice(1);
    const phone = "+" + digits;
    if (!/^[0-9a-f-]{36}$/i.test(employeeId) || !digits.startsWith("62") || digits.length < 10 || digits.length > 15 || !/^\d{4,6}$/.test(pin)) {
      return out(400, { error: "Periksa ID karyawan, nomor HP, dan PIN (4–6 angka)." });
    }
    const { data: employee } = await admin.from("employees").select("id,name,auth_user_id").eq("id", employeeId).maybeSingle();
    if (!employee) return out(404, { error: "Karyawan tidak ditemukan." });
    const { data: duplicate } = await admin.from("employees").select("id").eq("phone", phone).neq("id", employeeId).maybeSingle();
    if (duplicate) return out(409, { error: "Nomor HP sudah digunakan karyawan lain." });

    const email = "emp-" + employee.id + "@absensi.invalid";
    let authUserId = employee.auth_user_id;
    if (authUserId) {
      const { error } = await admin.auth.admin.updateUserById(authUserId, { email, email_confirm: true });
      if (error) throw error;
    } else {
      const { data, error } = await admin.auth.admin.createUser({
        email, email_confirm: true, password: crypto.randomUUID() + crypto.randomUUID(),
        user_metadata: { employee_id: employee.id, account_type: "employee" }
      });
      if (error || !data.user) throw error || new Error("Auth user gagal dibuat");
      authUserId = data.user.id;
    }
    const pinHash = await bcrypt.hash(pin, 12);
    const { error: profileError } = await admin.from("profiles").upsert({
      id: authUserId, full_name: employee.name, role: "employee", employee_id: employee.id
    }, { onConflict: "id" });
    if (profileError) throw profileError;
    const { error: saveError } = await admin.from("employees").update({
      phone, pin_hash: pinHash, auth_user_id: authUserId
    }).eq("id", employee.id);
    if (saveError) throw saveError;
    return out(200, { ok: true, message: "Akun karyawan berhasil disiapkan." });
  } catch (_) {
    return out(400, { error: "Pengaturan akun gagal. Periksa data dan konfigurasi Supabase." });
  }
});