/* Supabase cloud adapter for Absensi Karyawan.
 * Admin-only session. Uses legacy_id to preserve the old application IDs.
 * Never imports or deletes the original backup.
 */
(function () {
  'use strict';
  var URL = 'https://rzfijgcqwnybndnayubm.supabase.co';
  var KEY = 'sb_publishable_gXgmCqybte5HrkL3M46mVQ_PziyY5OM';
  var db = window.supabase.createClient(URL, KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  var timer = null, saving = false, queued = null, lastError = '', lastWriteAt = 0, refreshTimer = null;
  var $ = function (id) { return document.getElementById(id); };

  function gate(message) {
    var el = $('cloudGate');
    if (!el) {
      el = document.createElement('div');
      el.id = 'cloudGate';
      el.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#f4f6fb;display:grid;place-items:center;padding:20px;font:16px system-ui,sans-serif;color:#172033';
      document.body.appendChild(el);
    }
    el.innerHTML = '<section style="max-width:520px;background:white;padding:26px;border:1px solid #ddd;border-radius:16px;box-shadow:0 12px 40px #0001"><h2 style="margin-top:0">Aplikasi Absensi Online</h2><p>' + String(message).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];}) + '</p><p>Masuk menggunakan akun admin Supabase terlebih dahulu.</p><a href="koneksi-supabase.html" style="display:inline-block;background:#4f46e5;color:white;padding:12px 16px;border-radius:9px;text-decoration:none">Masuk sebagai admin</a></section>';
  }
  var statusTimer = null;
  function setStatus(message, bad) {
    var el = $('cloudSyncToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'cloudSyncToast';
      el.className = 'toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      el.style.zIndex = '9999';
      document.body.appendChild(el);
    }
    clearTimeout(statusTimer);
    el.textContent = message;
    el.style.background = bad ? '#991b1b' : '#166534';
    el.style.color = '#fff';
    el.classList.add('tampil');
    statusTimer = setTimeout(function () { el.classList.remove('tampil'); }, bad ? 4500 : 2800);
  }
  function showError(message) {
    lastError = message;
    console.error('[Absensi Supabase]', message);
    setStatus('Sinkronisasi gagal: ' + message, true);
  }
  async function allRows(table, select) {
    var out = [], from = 0, size = 1000;
    while (true) {
      var q = await db.from(table).select(select).range(from, from + size - 1);
      if (q.error) throw q.error;
      out = out.concat(q.data || []);
      if (!q.data || q.data.length < size) break;
      from += size;
    }
    return out;
  }
  function oldStatus(s) {
    return s === 'approved' ? 'disetujui' : s === 'rejected' ? 'ditolak' : s === 'pending' ? 'menunggu' : s;
  }
  function dbStatus(s) {
    return s === 'disetujui' || s === 'approved' ? 'approved' :
      s === 'ditolak' || s === 'rejected' ? 'rejected' : 'pending';
  }
  function buildData(rows) {
    var profilePhotoByEmployee = {};
    (rows.employee_profile_photos || []).forEach(function (p) { profilePhotoByEmployee[p.employee_id] = p.photo_data; });
    var emp = rows.employees.map(function (r) {
      var x = Object.assign({}, r.legacy_data || {});
      x.id = r.legacy_id || x.id || r.id;
      x.nama = r.name || x.nama || '';
      x.jabatan = r.position || x.jabatan || '';
      x.phone = r.phone || '';
      if (profilePhotoByEmployee[r.id]) x.foto = profilePhotoByEmployee[r.id];
      x.aktif = r.active !== false;
      x.absensiWajib = r.attendance_required !== false;
      x._cloudId = r.id;
      return x;
    });
    var byCloud = {};
    rows.employees.forEach(function (r) { byCloud[r.id] = r.legacy_id || (r.legacy_data || {}).id || r.id; });
    var att = rows.attendance.map(function (r) {
      var x = Object.assign({}, r.legacy_data || {});
      x.id = r.legacy_id || x.id || r.id;
      x.kid = byCloud[r.employee_id] || x.kid;
      x.tgl = r.work_date || x.tgl;
      x.masuk = r.check_in || x.masuk || null;
      x.pulang = r.check_out || x.pulang || null;
      x.check_in_selfie_path = r.check_in_selfie_path || x.check_in_selfie_path || null;
      x.check_out_selfie_path = r.check_out_selfie_path || x.check_out_selfie_path || null;
      return x;
    });
    var leaves = rows.leave_requests.map(function (r) {
      var x = Object.assign({}, r.legacy_data || {});
      x.id = r.legacy_id || x.id || r.id;
      x.kid = byCloud[r.employee_id] || x.kid;
      x.jenis = r.leave_type || x.jenis;
      x.dari = r.start_date || x.dari;
      x.sampai = r.end_date || x.sampai;
      x.status = oldStatus(r.status);
      x.diproses = r.reviewed_at || x.diproses || null;
      x.alasan = r.reason || x.alasan || '';
      x.t = r.created_at || x.t || new Date().toISOString();
      return x;
    });
    var setting = rows.settings || {};
    var saved = setting.settings || {};
    if (saved.data && typeof saved.data === 'object') saved = saved.data;
    var d = Object.assign({}, saved);
    d.versi = d.versi || 1;
    d.contoh = false;
    d.kantor = d.kantor || {lat:null,lng:null,radius:100,pakai:false,wajib:false};
    d.selfie = d.selfie || {pakai:false,wajib:false};
    d.pinAdmin = d.pinAdmin || '';
    d.uang = d.uang || {makan:25000,lembur:20000,potTelat:10000,potAlpa:75000,minLembur:30};
    d.shift = Array.isArray(d.shift) && d.shift.length ? d.shift : [
      {id:'pagi',nama:'Pagi',masuk:'08:00',pulang:'16:00',toleransi:10,ikon:'pagi'},
      {id:'siang',nama:'Siang',masuk:'13:00',pulang:'21:00',toleransi:10,ikon:'siang'},
      {id:'malam',nama:'Malam',masuk:'21:00',pulang:'05:00',toleransi:15,ikon:'malam'}
    ];
    d.karyawan = emp; d.absen = att; d.izin = leaves;
    return d;
  }
  async function fetchAll() {
    var results = await Promise.all([
      allRows('employees','id,legacy_id,name,position,phone,active,attendance_required,legacy_data'),
      allRows('attendance','id,legacy_id,employee_id,work_date,check_in,check_out,check_in_selfie_path,check_out_selfie_path,legacy_data'),
      allRows('leave_requests','id,legacy_id,employee_id,leave_type,start_date,end_date,reason,status,created_at,reviewed_at,legacy_data'),
      allRows('employee_profile_photos','employee_id,photo_data'),
      db.from('app_settings').select('id,company_name,settings').eq('id',true).maybeSingle()
    ]);
    if (results[4].error) throw results[4].error;
    return buildData({employees:results[0],attendance:results[1],leave_requests:results[2],employee_profile_photos:results[3],settings:results[4].data || {}});
  }
  async function saveAll(data) {
    lastWriteAt = Date.now();
    function uuid() {
      if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,function(c){var r=Math.random()*16|0;return (c==='x'?r:(r&3|8)).toString(16);});
    }
    var cloudEmployees = await allRows('employees','id,legacy_id,phone');
    var employeeId = {}, employeeRowId = {};
    cloudEmployees.forEach(function (x) { employeeId[x.legacy_id] = x.id; });
    for (var i=0;i<data.karyawan.length;i++) {
      var x = data.karyawan[i];
      var legacy = Object.assign({}, x); delete legacy._cloudId;
      var legacyId = String(x.id);
      var payload = {legacy_id:legacyId,name:x.nama || '',position:x.jabatan || '',active:x.aktif !== false,legacy_data:legacy};
      var e;
      if (employeeId[legacyId]) {
        if (x.phone && String(x.phone).trim()) payload.phone = String(x.phone).trim();
        e = await db.from('employees').update(payload).eq('id',employeeId[legacyId]);
      } else {
        var newId = uuid();
        payload.phone = x.phone && String(x.phone).trim() ? String(x.phone).trim() : null;
        e = await db.from('employees').insert(Object.assign({id:newId},payload));
        employeeId[legacyId] = newId;
      }
      if (e.error) throw e.error;
    }
    var activeLegacyIds = {};
    data.karyawan.forEach(function(x){activeLegacyIds[String(x.id)]=true;});
    for (var ce=0;ce<cloudEmployees.length;ce++) {
      var oldEmployee = cloudEmployees[ce];
      if (oldEmployee.legacy_id && !activeLegacyIds[oldEmployee.legacy_id]) {
        var deactivate = await db.from('employees').update({active:false}).eq('id',oldEmployee.id);
        if (deactivate.error) throw deactivate.error;
      }
    }
    cloudEmployees = await allRows('employees','id,legacy_id');
    cloudEmployees.forEach(function (x) { employeeId[x.legacy_id] = x.id; });
    var oldAttendance = await allRows('attendance','id,legacy_id,employee_id,work_date'), attendanceIds = {}, attendanceByDay = {};
    oldAttendance.forEach(function(x){if(x.legacy_id)attendanceIds[x.legacy_id]=x.id;if(x.employee_id&&x.work_date)attendanceByDay[x.employee_id+'|'+x.work_date]=x.id;});
    var attendanceByKey = {};
    data.absen.forEach(function (x) {
      var empId=employeeId[String(x.kid)]; if(!empId||!x.tgl)return;
      var key=empId+'|'+x.tgl, legacyId=String(x.id), prev=attendanceByKey[key];
      var row={id:attendanceIds[legacyId]||attendanceByDay[key]||uuid(),legacy_id:legacyId,employee_id:empId,work_date:x.tgl,
        check_in:x.masuk||null,check_out:x.pulang||null,check_in_selfie_path:x.check_in_selfie_path||null,check_out_selfie_path:x.check_out_selfie_path||null,legacy_data:Object.assign({},x)};
      if(prev){
        // One attendance row per employee/day. Merge rather than sending two conflicting rows in one UPSERT.
        row.id=prev.id; row.legacy_id=prev.legacy_id||row.legacy_id;
        ['check_in','check_out','check_in_selfie_path','check_out_selfie_path'].forEach(function(k){if(!row[k])row[k]=prev[k];});
        row.legacy_data=Object.assign({},prev.legacy_data||{},row.legacy_data||{});
      }
      attendanceByKey[key]=row;
    });
    var attendance=Object.keys(attendanceByKey).map(function(k){return attendanceByKey[k];});
    for (var j=0;j<attendance.length;j+=100) {
      var a = await db.from('attendance').upsert(attendance.slice(j,j+100),{onConflict:'id'});
      if (a.error) throw a.error;
    }
    var oldLeaves = await allRows('leave_requests','id,legacy_id'), leaveIds = {};
    oldLeaves.forEach(function(x){if(x.legacy_id)leaveIds[x.legacy_id]=x.id;});
    var leaveById = {};
    data.izin.forEach(function (x) {
      var empId=employeeId[String(x.kid)]; if(!empId||!x.dari||!x.sampai)return;
      var legacyId=String(x.id), row={id:leaveIds[legacyId]||(/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(legacyId)?legacyId:uuid()),legacy_id:legacyId,employee_id:empId,leave_type:x.jenis,
        start_date:x.dari,end_date:x.sampai,reason:x.alasan||'',status:dbStatus(x.status),
        created_at:x.t||new Date().toISOString(),reviewed_at:dbStatus(x.status)==='pending'?null:(x.diproses||new Date().toISOString()),legacy_data:Object.assign({},x)};
      var key=row.id;
      if(leaveById[key]){
        // Keep one version per row ID; prefer reviewed state and retain available metadata.
        var prev=leaveById[key];
        if(prev.status==='pending'&&row.status!=='pending')leaveById[key]=Object.assign({},prev,row);
        else leaveById[key].legacy_data=Object.assign({},prev.legacy_data||{},row.legacy_data||{});
      }else leaveById[key]=row;
    });
    var leaves=Object.keys(leaveById).map(function(k){return leaveById[k];});
    for (var k=0;k<leaves.length;k+=100) {
      var z = await db.from('leave_requests').upsert(leaves.slice(k,k+100),{onConflict:'id'});
      if (z.error) throw z.error;
    }
    var settings = {kantor:data.kantor,selfie:data.selfie,pinAdmin:data.pinAdmin,uang:data.uang,shift:data.shift};
    var st = await db.from('app_settings').upsert({id:true,company_name:'CV Maju Bersama',settings:settings,updated_at:new Date().toISOString()},{onConflict:'id'});
    if (st.error) throw st.error;
  }
  async function start() {
    var u = await db.auth.getUser();
    if (u.error || !u.data.user) { gate('Sesi admin belum ditemukan.'); return null; }
    var p = await db.from('profiles').select('role').eq('id',u.data.user.id).maybeSingle();
    if (p.error || !p.data || p.data.role !== 'admin') { gate('Akun yang aktif tidak memiliki role admin.'); return null; }
    try {
      var data = await fetchAll();
      if (!data.karyawan.length) throw new Error('Data karyawan kosong di Supabase. Aplikasi dihentikan agar tidak membuat data contoh.');
      var gateEl = $('cloudGate'); if (gateEl) gateEl.remove();
      var channel = db.channel('absensi-karyawan-live');
      ['employees','attendance','leave_requests','employee_profile_photos','app_settings'].forEach(function(table){
        channel.on('postgres_changes',{event:'*',schema:'public',table:table},function(){
          clearTimeout(refreshTimer);
          refreshTimer = setTimeout(async function(){
            if (saving || queued || Date.now() - lastWriteAt < 2500) return;
            try {
              var fresh = await fetchAll();
              window.dispatchEvent(new CustomEvent('absensi-cloud-refresh',{detail:fresh}));
            } catch(e) { showError(e.message || String(e)); }
          },700);
        });
      });
      channel.subscribe();
      return data;
    } catch (e) {
      gate('Gagal membaca data Supabase: ' + (e.message || e));
      throw e;
    }
  }
  function save(data) {
    queued = data;
    clearTimeout(timer);
    timer = setTimeout(async function () {
      if (saving || !queued) return;
      var snapshot = queued; queued = null; saving = true;
      try { await saveAll(snapshot); lastError = ''; setStatus('Terhubung ke Supabase', false); }
      catch (e) { showError(e.message || String(e)); queued = snapshot; }
      finally { saving = false; if (queued) save(queued); }
    }, 900);
  }
  async function resetAttendance(legacyEmployeeId, workDate) {
    if (saving || queued) throw new Error('Tunggu sinkronisasi selesai sebelum reset.');
    var auth = await db.auth.getUser();
    if (auth.error || !auth.data.user) throw new Error('Sesi admin tidak valid.');
    var profile = await db.from('profiles').select('role').eq('id', auth.data.user.id).maybeSingle();
    if (profile.error || !profile.data || profile.data.role !== 'admin') throw new Error('Hanya admin yang boleh mereset absensi.');
    var emp = await db.from('employees').select('id').eq('legacy_id', String(legacyEmployeeId)).maybeSingle();
    if (emp.error || !emp.data) throw new Error('Data karyawan tidak ditemukan.');
    var row = await db.from('attendance').select('id,check_in_selfie_path,check_out_selfie_path,selfie_path').eq('employee_id', emp.data.id).eq('work_date', workDate).maybeSingle();
    if (row.error) throw row.error;
    if (!row.data) return {deleted:0};
    var del = await db.from('attendance').delete().eq('id', row.data.id).select('id');
    if (del.error) throw del.error;
    var paths = [row.data.check_in_selfie_path,row.data.check_out_selfie_path,row.data.selfie_path].filter(Boolean);
    if (paths.length) await db.storage.from('attendance-selfies').remove(Array.from(new Set(paths)));
    return {deleted:(del.data||[]).length};
  }
  async function editAttendanceTimes(legacyEmployeeId, workDate, checkIn, checkOut, shiftSchedule) {
    if (saving || queued) throw new Error('Tunggu sinkronisasi selesai sebelum mengedit jam.');
    var auth = await db.auth.getUser();
    if (auth.error || !auth.data.user) throw new Error('Sesi admin tidak valid.');
    var profile = await db.from('profiles').select('role').eq('id',auth.data.user.id).maybeSingle();
    if (profile.error || !profile.data || profile.data.role !== 'admin') throw new Error('Hanya admin yang boleh mengubah jam absensi.');
    var emp = await db.from('employees').select('id').eq('legacy_id',String(legacyEmployeeId)).maybeSingle();
    if (emp.error || !emp.data) throw new Error('Data karyawan tidak ditemukan.');
    var found = await db.from('attendance').select('id,check_in,check_out,legacy_data').eq('employee_id',emp.data.id).eq('work_date',workDate).maybeSingle();
    if (found.error) throw found.error;
    var legacy = Object.assign({},found.data && found.data.legacy_data || {});
    if (!found.data) legacy = {id:'admin-'+legacyEmployeeId+'-'+workDate,kid:String(legacyEmployeeId),tgl:workDate,jadwal:shiftSchedule||{},masuk:null,pulang:null};
    var jadwal = legacy.jadwal || {};
    var batasPulang = null;
    if (jadwal.masuk && jadwal.pulang) {
      batasPulang = new Date(workDate + 'T' + jadwal.pulang + ':00');
      var masukMenit = Number(String(jadwal.masuk).slice(0,2))*60 + Number(String(jadwal.masuk).slice(3,5));
      var pulangMenit = Number(String(jadwal.pulang).slice(0,2))*60 + Number(String(jadwal.pulang).slice(3,5));
      if (pulangMenit <= masukMenit) batasPulang.setDate(batasPulang.getDate()+1);
    }
    var canEditCheckout = !!batasPulang && Date.now() >= batasPulang.getTime();
    var currentCheckout = found.data ? (found.data.check_out || (found.data.legacy_data && found.data.legacy_data.pulang) || null) : null;
    // Sebelum jadwal pulang, abaikan nilai checkout dari form dan pertahankan nilai cloud.
    // Dengan demikian admin tetap dapat menyimpan koreksi jam masuk tanpa mengisi jam pulang.
    var finalCheckout = canEditCheckout ? (checkOut || null) : currentCheckout;
    legacy.id = legacy.id || ('admin-' + legacyEmployeeId + '-' + workDate);
    legacy.kid = String(legacyEmployeeId); legacy.tgl = workDate;
    legacy.masuk = checkIn || null; legacy.pulang = finalCheckout;
    var payload={legacy_id:String(legacy.id),employee_id:emp.data.id,work_date:workDate,check_in:checkIn || null,check_out:finalCheckout,legacy_data:legacy};
    var upd = found.data
      ? await db.from('attendance').update(payload).eq('id',found.data.id).select('id')
      : await db.from('attendance').insert(payload).select('id');
    if (upd.error) throw upd.error;
    if (!upd.data || !upd.data.length) throw new Error('Perubahan ditolak oleh kebijakan akses database.');
    return {updated:true};
  }
  async function logout() { clearTimeout(timer); queued = null; await db.auth.signOut(); location.href = "koneksi-supabase.html"; }
  window.AbsensiCloud = { start:start, save:save, logout:logout, resetAttendance:resetAttendance, editAttendanceTimes:editAttendanceTimes, getClient:function(){return db;} };
})();
