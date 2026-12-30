import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import bcrypt from "npm:bcryptjs@2.4.3";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: cors });
}

function normalizePhone(value: unknown): string {
  let digits = String(value ?? "").replace(/\D/g, "");
  if (digits.startsWith("0")) digits = "62" + digits.slice(1);
  if (!digits.startsWith("62")) throw new Error("Format nomor HP tidak valid.");
  return "+" + digits;
}

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "Metode tidak diizinkan." });

  try {
    const { phone, pin } = await req.json();
    const normalized = normalizePhone(phone);
    const pinText = String(pin ?? "");
    if (!/^\d{4,6}$/.test(pinText)) return reply(400, { error: "PIN harus 4–6 angka." });

    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const phoneHash = await sha256(normalized);

    const limit = await admin.rpc("consume_employee_login_attempt", { p_phone_hash: phoneHash });
    if (limit.error) throw limit.error;
    if (limit.data !== true) return reply(429, { error: "Terlalu banyak percobaan. Coba lagi setelah 15 menit." });

    const { data: employee, error: lookupError } = await admin
      .from("employees")
      .select("id, name, auth_user_id, pin_hash, active")
      .eq("phone", normalized)
      .maybeSingle();

    if (lookupError) throw lookupError;
    if (!employee || employee.active === false || !employee.pin_hash) {
      return reply(401, { error: "Nomor HP atau PIN tidak sesuai." });
    }

    const valid = await bcrypt.compare(pinText, employee.pin_hash);
    if (!valid) return reply(401, { error: "Nomor HP atau PIN tidak sesuai." });

    if (!employee.auth_user_id) {
      return reply(403, { error: "Akun belum diaktifkan admin. Hubungi admin." });
    }

    const { data: userData, error: userError } = await admin.auth.admin.getUserById(employee.auth_user_id);
    if (userError || !userData.user) return reply(403, { error: "Akun karyawan belum siap. Hubungi admin." });

    const email = userData.user.email;
    if (!email) return reply(403, { error: "Akun karyawan belum siap. Hubungi admin." });

    const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
      type: "magiclink",
      email,
    });
    if (linkError || !linkData.properties?.hashed_token) throw linkError ?? new Error("Gagal membuat sesi login.");

    await admin.rpc("clear_employee_login_attempts", { p_phone_hash: phoneHash });
    return reply(200, {
      token_hash: linkData.properties.hashed_token,
      employee_name: employee.name,
    });
  } catch (_error) {
    // Do not log phone numbers, PINs, hashes, or credential-related database values.
    return reply(400, { error: "Login tidak dapat diproses. Periksa nomor HP dan coba lagi." });
  }
});
