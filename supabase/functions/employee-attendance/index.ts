import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": "https://indexbdo.vercel.app", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Content-Type": "application/json" };
const out = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: cors });
function jakartaDate() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const p: Record<string,string> = {}; for (const x of parts) p[x.type] = x.value;
  return `${p.year}-${p.month}-${p.day}`;
}
function distanceMeters(a:number,b:number,c:number,d:number) {
  const rad=(v:number)=>v*Math.PI/180, x=rad(c-a), y=rad(d-b);
  const h=Math.sin(x/2)**2+Math.cos(rad(a))*Math.cos(rad(c))*Math.sin(y/2)**2;
  return 6371000*2*Math.atan2(Math.sqrt(h),Math.sqrt(1-h));
}
function decodeImage(value:unknown) {
  if(typeof value!=="string"||value.length>7000000) throw new Error("Foto selfie tidak valid atau terlalu besar.");
  const m=value.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if(!m) throw new Error("Format foto selfie harus JPEG, PNG, atau WebP.");
  const binary=atob(m[2]); if(binary.length>5*1024*1024) throw new Error("Ukuran selfie maksimal 5 MB.");
  const bytes=new Uint8Array(binary.length); for(let i=0;i<binary.length;i++) bytes[i]=binary.charCodeAt(i);
  return {bytes,mime:m[1],ext:m[1]==="image/png"?"png":m[1]==="image/webp"?"webp":"jpg"};
}
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return out(405,{error:"Metode tidak diizinkan."});
 let uploadedPath="";
 try{
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
  if(!token)return out(401,{error:"Silakan login kembali."});
  const url=Deno.env.get("SUPABASE_URL")!, anon=Deno.env.get("SUPABASE_ANON_KEY")||Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!, secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const caller=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}}});
  const {data:auth,error:authError}=await caller.auth.getUser();
  if(authError||!auth.user)return out(401,{error:"Sesi login tidak valid. Silakan login kembali."});
  const admin=createClient(url,secret,{auth:{persistSession:false}});
  const {data:profile}=await admin.from("profiles").select("role,employee_id").eq("id",auth.user.id).maybeSingle();
  if(profile?.role!=="employee"||!profile.employee_id)return out(403,{error:"Akun ini bukan akun karyawan."});
  const {data:employee}=await admin.from("employees").select("id,active,legacy_data").eq("id",profile.employee_id).maybeSingle();
  if(!employee||employee.active===false)return out(403,{error:"Akun karyawan tidak aktif."});
  const body=await req.json(), action=body.action==="check_in"?"check_in":body.action==="check_out"?"check_out":"";
  if(!action)return out(400,{error:"Jenis absensi tidak valid."});
  const lat=Number(body.lat),lng=Number(body.lng),hasCoords=body.lat!==null&&body.lat!==undefined&&body.lng!==null&&body.lng!==undefined&&Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180;
  const {data:settingRow,error:settingError}=await admin.from("app_settings").select("settings").eq("id",true).maybeSingle();
  if(settingError)throw settingError;
  const settings=settingRow?.settings||{},office=settings.kantor||{},selfieSettings=settings.selfie||{};
  if((office.pakai||office.wajib)&&!hasCoords)return out(400,{error:"Lokasi GPS wajib diaktifkan untuk absensi."});
  let distance:number|null=null;
  if(hasCoords&&Number.isFinite(Number(office.lat))&&Number.isFinite(Number(office.lng)))distance=Math.round(distanceMeters(lat,lng,Number(office.lat),Number(office.lng)));
  if(office.wajib&&(distance===null||distance>Number(office.radius||0)))return out(403,{error:`Anda berada di luar radius kantor (${distance===null?"lokasi tidak terbaca":distance+" meter"}).`});
  let image=null;if(body.selfie)image=decodeImage(body.selfie);
  if(selfieSettings.wajib&&!image)return out(400,{error:"Foto selfie wajib diambil sebelum absen."});
  const shifts=Array.isArray(settings.shift)?settings.shift:[];
  const employeeShift=shifts.find((x:any)=>x.id===(employee.legacy_data||{}).shift)||shifts[0]||null;
  const nowJakarta=new Date(new Date().toLocaleString("en-US",{timeZone:"Asia/Jakarta"}));
  const minuteNow=nowJakarta.getHours()*60+nowJakarta.getMinutes();
  const start=employeeShift?.masuk?Number(employeeShift.masuk.slice(0,2))*60+Number(employeeShift.masuk.slice(3,5)):null;
  const end=employeeShift?.pulang?Number(employeeShift.pulang.slice(0,2))*60+Number(employeeShift.pulang.slice(3,5)):null;
  const overnight=start!==null&&end!==null&&end<start;
  const workDate=overnight&&minuteNow<=end?(()=>{const d=new Date(nowJakarta);d.setDate(d.getDate()-1);return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");})():jakartaDate();
  const now=new Date().toISOString(),gps=hasCoords?{lat,lng,distance_m:distance}:null;
  let {data:existing,error:readError}=await admin.from("attendance").select("id,legacy_id,check_in,check_out,legacy_data").eq("employee_id",employee.id).eq("work_date",workDate).maybeSingle();
  if(readError)throw readError;
  // If an overnight employee checks out a little after the scheduled end (e.g. 05:01),
  // keep checkout attached to yesterday's still-open shift instead of today's date.
  if(action==="check_out"&&overnight&&(!existing||!existing.check_in||existing.check_out)){
    const prev=new Date(nowJakarta);prev.setDate(prev.getDate()-1);
    const prevDate=prev.getFullYear()+"-"+String(prev.getMonth()+1).padStart(2,"0")+"-"+String(prev.getDate()).padStart(2,"0");
    const prior=await admin.from("attendance").select("id,legacy_id,check_in,check_out,legacy_data").eq("employee_id",employee.id).eq("work_date",prevDate).maybeSingle();
    if(prior.error)throw prior.error;
    if(prior.data?.check_in&&!prior.data.check_out){existing=prior.data;workDate=prevDate;}
  }
  if(action==="check_in"&&existing?.check_in)return out(409,{error:"Absensi masuk hari ini sudah tercatat."});
  if(action==="check_out"&&!existing?.check_in)return out(409,{error:"Anda belum melakukan absen masuk hari ini."});
  if(action==="check_out"&&existing.check_out)return out(409,{error:"Absensi pulang hari ini sudah tercatat."});
  if(image){
   const path=`${employee.id}/${workDate}/${action}-${crypto.randomUUID()}.${image.ext}`;
   const {error}=await admin.storage.from("attendance-selfies").upload(path,image.bytes,{contentType:image.mime,upsert:false,cacheControl:"0"});
   if(error)throw error;uploadedPath=path;
  }
  if(action==="check_in"){
   if(existing?.check_in)return out(409,{error:"Absensi masuk hari ini sudah tercatat."});
   const payload={legacy_id:existing?.legacy_id||("mobile-"+employee.id+"-"+workDate),check_in:now,check_in_lat:hasCoords?lat:null,check_in_lng:hasCoords?lng:null,check_in_selfie_path:uploadedPath||null,selfie_path:uploadedPath||null,legacy_data:{...(existing?.legacy_data||{}),sumber:"hp",foto:!!uploadedPath,lokasi:gps,check_in_lokasi:gps,check_in_selfie_path:uploadedPath||null}};
   let saved;
   if(existing)saved=await admin.from("attendance").update(payload).eq("id",existing.id).is("check_in",null).select("id").maybeSingle();
   else saved=await admin.from("attendance").insert({employee_id:employee.id,work_date:workDate,...payload}).select("id").maybeSingle();
   if(saved.error){if(saved.error.code==="23505"){if(uploadedPath)await admin.storage.from("attendance-selfies").remove([uploadedPath]);return out(409,{error:"Absensi masuk hari ini sudah tercatat."});}throw saved.error;}
   if(!saved.data){if(uploadedPath)await admin.storage.from("attendance-selfies").remove([uploadedPath]);return out(409,{error:"Absensi masuk sudah diproses dari perangkat lain."});}
  }else{
   if(!existing?.check_in)return out(409,{error:"Anda belum melakukan absen masuk hari ini."});
   if(existing.check_out)return out(409,{error:"Absensi pulang hari ini sudah tercatat."});
      // Overtime starts one hour after the scheduled shift end.
   let scheduledEnd:Date|null=null;
   if(employeeShift?.pulang){
    scheduledEnd=new Date(workDate+"T"+employeeShift.pulang.slice(0,5)+":00+07:00");
    if(overnight)scheduledEnd=new Date(scheduledEnd.getTime()+24*60*60*1000);
   }
   const overtimeStart=scheduledEnd?new Date(scheduledEnd.getTime()+60*60*1000):null;
   const overtimeMinutes=overtimeStart?Math.max(0,Math.floor((Date.now()-overtimeStart.getTime())/60000)):0;
   const overtimeStartIso=overtimeStart?overtimeStart.toISOString():null;
   const {data:saved,error}=await admin.from("attendance").update({check_out:now,check_out_lat:hasCoords?lat:null,check_out_lng:hasCoords?lng:null,check_out_selfie_path:uploadedPath||null,legacy_data:{...(existing.legacy_data||{}),sumber:"hp",foto:!!(uploadedPath||existing.legacy_data?.foto),lokasiPulang:gps,check_out_lokasi:gps,check_out_selfie_path:uploadedPath||null,lembur:overtimeMinutes,overtime_minutes:overtimeMinutes,overtime_start:overtimeStartIso}}).eq("id",existing.id).is("check_out",null).select("id").maybeSingle();
   if(error)throw error;if(!saved){if(uploadedPath)await admin.storage.from("attendance-selfies").remove([uploadedPath]);return out(409,{error:"Absensi pulang sudah diproses dari perangkat lain."});}
  }
  return out(200,{ok:true,action,work_date:workDate,recorded_at:now,distance_m:distance});
 }catch(error){
  if(uploadedPath){try{const admin=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});await admin.storage.from("attendance-selfies").remove([uploadedPath]);}catch(_){}}
  console.error("employee-attendance error",error);
  return out(400,{error:error instanceof Error?error.message:"Absensi gagal disimpan. Coba kembali."});
 }
});