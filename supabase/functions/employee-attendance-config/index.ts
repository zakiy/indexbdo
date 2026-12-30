import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": "https://indexbdo.vercel.app", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Content-Type": "application/json" };
const out=(status:number,body:Record<string,unknown>)=>new Response(JSON.stringify(body),{status,headers:cors});
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return out(405,{error:"Metode tidak diizinkan."});
 try{
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
  if(!token)return out(401,{error:"Sesi login tidak ditemukan."});
  const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")||Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!,secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const caller=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}}});
  const {data:auth,error}=await caller.auth.getUser();if(error||!auth.user)return out(401,{error:"Sesi tidak valid."});
  const admin=createClient(url,secret,{auth:{persistSession:false}});
  const {data:profile}=await admin.from("profiles").select("role,employee_id").eq("id",auth.user.id).maybeSingle();
  if(profile?.role!=="employee"||!profile.employee_id)return out(403,{error:"Hanya akun karyawan."});
  const {data:employee,error:employeeError}=await admin.from("employees").select("legacy_data").eq("id",profile.employee_id).maybeSingle();
  if(employeeError)throw employeeError;
  const {data:row,error:settingError}=await admin.from("app_settings").select("settings").eq("id",true).maybeSingle();
  if(settingError)throw settingError;const settings=row?.settings||{}, legacy=employee?.legacy_data||{};
  const shifts=Array.isArray(settings.shift)?settings.shift:[];
  const shift=shifts.find((x:any)=>x.id===legacy.shift)||shifts[0]||null;
  return out(200,{ok:true,kantor:settings.kantor||{},selfie:settings.selfie||{},shift});
 }catch(_){return out(400,{error:"Pengaturan absensi tidak dapat dimuat."});}
});