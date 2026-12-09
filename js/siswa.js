// =========================================================================
// MODUL SISWA PKL: ABSENSI GPS, IZIN/SAKIT, SUSULAN, LOGBOOK & LAPORAN PDF
// =========================================================================
import {
  PAGE_SIZE, MAX_GURU_CHANGES, JAM_MASUK_MULAI_MENIT, JAM_PULANG_MAKS_MENIT, state
} from './config.js';
import { dbPut, dbPatch, dbDelete, isUserOnline } from './firebase.js';
import { getPimpinanByTempat, getPembimbingDudikaByTempat, openProfileModal } from './auth.js';
import {
  getLocalIsoDate, formatTanggalIndonesia, formatJamIndonesia, formatIndoShortDate,
  getMinutesSinceMidnight, compressImageCanvas, showPopupAlert, showPopupConfirm,
  renderPaginationControls, renderAbsenBadgeWithTimeStatus, renderLocationCellHTML,
  renderPhotoCellHTML, renderJurnalPhotoCellHTML, resolveAbsenDateRange,
  matchesAbsenDateFilter, updateAbsenPeriodBadge
} from './utils.js';

function getStatusBadgeHTML(role, id) {
  const online = isUserOnline(role, id);
  if (online) {
    return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/70">
      <span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span> Online
    </span>`;
  }
  return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-400">
    <span class="w-1.5 h-1.5 rounded-full bg-slate-300"></span> Offline
  </span>`;
}

export function renderSiswa() {
  const u = state.currentUser;
  if (!u) return;

  const pimpinanName = getPimpinanByTempat(u.tempat);
  const pembimbingDudikaName = getPembimbingDudikaByTempat(u.tempat);
  const usedChanges = Number(u.guruChangeCount || 0);
  const remChanges = Math.max(0, MAX_GURU_CHANGES - usedChanges);

  document.getElementById("siswaInfo").innerHTML = `
    NISN: <strong class="text-slate-700">${u.id}</strong> • Kelas: <strong class="text-slate-700">${u.kelas || "-"}</strong> • Tempat PKL: <strong class="text-violet-700">${u.tempat || "-"}</strong>
  `;

  const allUsers = Object.values(state.dbCache.users || {}).filter(Boolean);
  const guruUser = allUsers.find(x => x.role === "guru" && x.name === u.guru);
  const dudikaUser = allUsers.find(x => x.role === "dudika" && x.tempat === u.tempat);

  document.getElementById("siswaPembimbingStatus").innerHTML = `
    <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-slate-100 text-slate-700 font-medium">
      Guru: <strong>${u.guru || "-"}</strong> ${guruUser ? getStatusBadgeHTML("guru", guruUser.id) : ""}
      <button type="button" onclick="openProfileModal()" class="ml-1 text-[10px] font-bold text-violet-700 hover:underline" title="Ubah Guru Pembimbing (Sisa ${remChanges}x)">✎ Ubah (${remChanges}x)</button>
    </span>
    <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-50 text-amber-800 border border-amber-200/70 font-medium">
      Pimpinan DUDIKA: <strong>${pimpinanName || "Belum diisi"}</strong>
    </span>
    <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-violet-50 text-violet-800 border border-violet-200/70 font-medium">
      Pembimbing DUDIKA: <strong>${pembimbingDudikaName || "Belum diisi"}</strong> ${dudikaUser ? getStatusBadgeHTML("dudika", dudikaUser.id) : ""}
    </span>
  `;

  const myGrade = state.dbCache.grades[u.id] || {};
  const nDudika = myGrade.dudikaAvg ?? null;
  const nGuru = myGrade.guruScore ?? null;
  document.getElementById("siswaNilaiDudika").textContent = nDudika !== null ? nDudika : "-";
  document.getElementById("siswaCatatanDudika").textContent = myGrade.catatanDudika ? `Catatan DUDIKA: "${myGrade.catatanDudika}"` : "";
  document.getElementById("siswaNilaiGuru").textContent = nGuru !== null ? nGuru : "-";
  if (nDudika !== null && nGuru !== null) {
    document.getElementById("siswaNilaiAkhir").textContent = ((nDudika * 0.6) + (nGuru * 0.4)).toFixed(2);
  } else {
    document.getElementById("siswaNilaiAkhir").textContent = "Menunggu Lengkap";
  }

  const myReportMeta = state.dbCache.reportsMeta[u.id];
  const badgeEl = document.getElementById("siswaReportStatusBadge");
  const boxEl = document.getElementById("siswaUploadedReportBox");
  if (myReportMeta && myReportMeta.fileName) {
    badgeEl.innerHTML = `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">✓ Laporan Terunggah</span>`;
    boxEl.classList.remove("hidden");
    document.getElementById("uploadedReportTitle").textContent = `${myReportMeta.title} (${myReportMeta.fileName})`;
    document.getElementById("uploadedReportMeta").textContent = `Ukuran: ${myReportMeta.sizeKB} KB • Diunggah pada ${myReportMeta.uploadedAt}`;
  } else {
    badgeEl.innerHTML = `<span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">Belum Unggah PDF</span>`;
    boxEl.classList.add("hidden");
  }

  const jurnalDateInput = document.getElementById("jurnalTanggal");
  if (jurnalDateInput && !jurnalDateInput.value) {
    jurnalDateInput.value = getLocalIsoDate(new Date());
  }

  // Rekap Absen Siswa
  const allMyAbsensiEntries = Object.entries(state.dbCache.attendance || {})
    .filter(([, a]) => a.siswaId === u.id)
    .reverse();

  const siswaPeriodRange = resolveAbsenDateRange("siswa");
  const myAbsensiEntries = allMyAbsensiEntries.filter(([attKey, a]) =>
    matchesAbsenDateFilter(a, attKey, "siswa", siswaPeriodRange)
  );
  updateAbsenPeriodBadge("siswa", myAbsensiEntries.length, siswaPeriodRange);

  const badgeAbsen = document.getElementById("badgeSiswaAbsenCount");
  if (badgeAbsen) badgeAbsen.textContent = allMyAbsensiEntries.length;

  const absenPage = state.pageState.siswa_absen;
  const pagedAbsensi = myAbsensiEntries.slice((absenPage - 1) * PAGE_SIZE, absenPage * PAGE_SIZE);

  document.getElementById("siswaAbsensiTable").innerHTML = pagedAbsensi.map(([attKey, a], idx) => {
    const rowNum = ((absenPage - 1) * PAGE_SIZE) + idx + 1;
    return `
      <tr class="hover:bg-slate-50/80 transition">
        <td class="p-3.5 pl-5 text-slate-400 font-semibold">${rowNum}</td>
        <td class="p-3.5">${renderAbsenBadgeWithTimeStatus(a)}</td>
        <td class="p-3.5 text-slate-700 font-medium">${a.waktu || "-"}</td>
        <td class="p-3.5">${renderLocationCellHTML(a)}</td>
        <td class="p-3.5 pr-5 text-center">${renderPhotoCellHTML(attKey, a)}</td>
      </tr>
    `;
  }).join("") || `<tr><td colspan="5" class="p-6 text-center text-slate-400">Tidak ada riwayat absensi pada periode yang dipilih.</td></tr>`;

  renderPaginationControls("siswaAbsenPagination", "siswa_absen", myAbsensiEntries.length, absenPage);

  // Rekap Jurnal Siswa
  const myJournals = Object.values(state.dbCache.journals || {})
    .filter(j => j.siswaId === u.id)
    .sort((a, b) => (b.tanggal || "").localeCompare(a.tanggal || ""));

  const badgeJurnal = document.getElementById("badgeSiswaJurnalCount");
  if (badgeJurnal) badgeJurnal.textContent = myJournals.length;

  const jurnalPage = state.pageState.siswa_jurnal;
  const pagedJournals = myJournals.slice((jurnalPage - 1) * PAGE_SIZE, jurnalPage * PAGE_SIZE);

  document.getElementById("siswaJurnalTable").innerHTML = pagedJournals.map(j => `
    <tr class="hover:bg-slate-50/80 transition">
      <td class="p-3.5 pl-5 whitespace-nowrap font-semibold text-slate-700">${j.tanggal}</td>
      <td class="p-3.5">
        <div class="font-medium text-slate-800">${j.kegiatan}</div>
        ${j.alat ? `<div class="text-[11px] text-slate-400 mt-0.5">Alat: ${j.alat}</div>` : ""}
      </td>
      <td class="p-3.5 text-center">${renderJurnalPhotoCellHTML(j)}</td>
      <td class="p-3.5">${j.parafDudika ? '<span class="px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/70">✓ Diparaf</span>' : '<span class="text-slate-400">Menunggu</span>'}</td>
      <td class="p-3.5"><span class="px-2.5 py-0.5 rounded-lg text-[11px] font-bold ${j.statusGuru === 'Disetujui' ? 'bg-violet-50 text-violet-700 border border-violet-200/70' : j.statusGuru === 'Revisi' ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-600'}">${j.statusGuru || 'Menunggu'}</span></td>
      <td class="p-3.5 text-slate-500 italic">${j.catatanGuru || "-"}</td>
      <td class="p-3.5 pr-5 text-center whitespace-nowrap no-print">
        <div class="inline-flex gap-1.5">
          <button type="button" onclick="openEditJurnalModal('${j.id}')" class="bg-amber-500 hover:bg-amber-600 text-white px-2.5 py-1 rounded-lg text-[11px] font-bold transition" title="Edit Jurnal">✎ Edit</button>
          <button type="button" onclick="deleteJurnalEntry('${j.id}')" class="bg-rose-600 hover:bg-rose-700 text-white px-2.5 py-1 rounded-lg text-[11px] font-bold transition" title="Hapus Jurnal">🗑</button>
        </div>
      </td>
    </tr>
  `).join("") || `<tr><td colspan="7" class="p-6 text-center text-slate-400">Belum ada jurnal kegiatan.</td></tr>`;

  renderPaginationControls("siswaJurnalPagination", "siswa_jurnal", myJournals.length, jurnalPage);
}

// =========================================================================
// LOGIKA JURNAL HARIAN
// =========================================================================
export function clearJurnalPhoto() {
  state.jurnalCompressedPhotoBase64 = "";
  const input = document.getElementById("jurnalPhotoInput");
  if (input) input.value = "";
  document.getElementById("jurnalPhotoPreviewBox").classList.add("hidden");
  document.getElementById("jurnalPhotoPreview").src = "";
}

export function handleJurnalPhotoChange(e) {
  const file = e.target.files[0];
  if (!file || !file.type.startsWith("image/")) return;
  const reader = new FileReader();
  reader.onload = function (evt) {
    const img = new Image();
    img.onload = function () {
      state.jurnalCompressedPhotoBase64 = compressImageCanvas(img, 360, 0.45);
      document.getElementById("jurnalPhotoPreview").src = state.jurnalCompressedPhotoBase64;
      document.getElementById("jurnalPhotoPreviewBox").classList.remove("hidden");
    };
    img.src = evt.target.result;
  };
  reader.readAsDataURL(file);
}

export async function submitJurnal(e, syncCallback) {
  e.preventDefault();
  const btn = document.getElementById("btnSubmitJurnal");
  btn.disabled = true;
  btn.textContent = "Mengirim Jurnal...";

  try {
    const id = "jrn_" + Date.now();
    const tanggalDipilih = document.getElementById("jurnalTanggal").value || getLocalIsoDate(new Date());

    await dbPut(`journals/${id}`, {
      id,
      siswaId: state.currentUser.id,
      siswaName: state.currentUser.name,
      tempat: state.currentUser.tempat || "",
      guru: state.currentUser.guru || "",
      tanggal: tanggalDipilih,
      kegiatan: document.getElementById("jurnalKegiatan").value.trim(),
      alat: document.getElementById("jurnalAlat").value.trim(),
      photoData: state.jurnalCompressedPhotoBase64 || "",
      parafDudika: false,
      statusGuru: "Menunggu",
      catatanGuru: ""
    });

    document.getElementById("jurnalKegiatan").value = "";
    document.getElementById("jurnalAlat").value = "";
    clearJurnalPhoto();
    showPopupAlert("Jurnal Tersimpan", `Catatan kegiatan tanggal ${tanggalDipilih} berhasil dikirim.`, "success");
    if (syncCallback) await syncCallback(true);
  } finally {
    btn.disabled = false;
    btn.textContent = "+ Kirim Jurnal Harian";
  }
}

export function openEditJurnalModal(jId) {
  const j = state.dbCache.journals[jId];
  const u = state.currentUser;
  if (!j || !u) return;

  if (u.role !== "admin" && !(u.role === "siswa" && j.siswaId === u.id)) {
    showPopupAlert("Akses Ditolak", "Anda tidak memiliki izin untuk mengedit jurnal ini.", "error");
    return;
  }

  document.getElementById("editJurnalId").value = jId;
  document.getElementById("editJurnalTanggal").value = j.tanggal || getLocalIsoDate(new Date());
  document.getElementById("editJurnalKegiatan").value = j.kegiatan || "";
  document.getElementById("editJurnalAlat").value = j.alat || "";

  const siswaBox = document.getElementById("editJurnalSiswaInfoBox");
  if (u.role === "admin") {
    siswaBox.classList.remove("hidden");
    siswaBox.innerHTML = `<strong>Siswa:</strong> ${j.siswaName || "-"} (${j.siswaId}) • <strong>Tempat PKL:</strong> ${j.tempat || "-"}`;
  } else {
    siswaBox.classList.add("hidden");
  }

  const photoInput = document.getElementById("editJurnalPhotoInput");
  if (photoInput) photoInput.value = "";

  state.editJurnalPhotoBase64 = j.photoData || "";
  const previewBox = document.getElementById("editJurnalCurrentPhotoBox");
  const previewImg = document.getElementById("editJurnalPhotoPreview");
  if (state.editJurnalPhotoBase64) {
    previewImg.src = state.editJurnalPhotoBase64;
    previewBox.classList.remove("hidden");
  } else {
    previewImg.src = "";
    previewBox.classList.add("hidden");
  }
  document.getElementById("editJurnalModal").classList.remove("hidden");
}

export function closeEditJurnalModal() {
  document.getElementById("editJurnalModal").classList.add("hidden");
}

export function removeEditJurnalPhoto() {
  state.editJurnalPhotoBase64 = "";
  const photoInput = document.getElementById("editJurnalPhotoInput");
  if (photoInput) photoInput.value = "";
  document.getElementById("editJurnalPhotoPreview").src = "";
  document.getElementById("editJurnalCurrentPhotoBox").classList.add("hidden");
}

export function handleEditJurnalPhotoChange(e) {
  const file = e.target.files[0];
  if (!file || !file.type.startsWith("image/")) return;
  const reader = new FileReader();
  reader.onload = function (evt) {
    const img = new Image();
    img.onload = function () {
      state.editJurnalPhotoBase64 = compressImageCanvas(img, 360, 0.45);
      document.getElementById("editJurnalPhotoPreview").src = state.editJurnalPhotoBase64;
      document.getElementById("editJurnalCurrentPhotoBox").classList.remove("hidden");
    };
    img.src = evt.target.result;
  };
  reader.readAsDataURL(file);
}

export async function submitEditJurnal(e, syncCallback) {
  e.preventDefault();
  const jId = document.getElementById("editJurnalId").value;
  const j = state.dbCache.journals[jId];
  const u = state.currentUser;
  if (!j || !u) return;

  if (u.role !== "admin" && !(u.role === "siswa" && j.siswaId === u.id)) return;

  const btn = document.getElementById("btnSaveEditJurnal");
  btn.disabled = true;
  btn.textContent = "Menyimpan...";

  try {
    const patchPayload = {
      tanggal: document.getElementById("editJurnalTanggal").value,
      kegiatan: document.getElementById("editJurnalKegiatan").value.trim(),
      alat: document.getElementById("editJurnalAlat").value.trim(),
      photoData: state.editJurnalPhotoBase64 || ""
    };
    if (u.role === "siswa" && j.statusGuru === "Revisi") {
      patchPayload.statusGuru = "Menunggu";
    }

    // Menggunakan PATCH parsial agar hemat bandwidth
    await dbPatch(`journals/${jId}`, patchPayload);
    closeEditJurnalModal();
    showPopupAlert("Jurnal Diperbarui", "Perubahan data jurnal kegiatan berhasil disimpan.", "success");
    if (syncCallback) await syncCallback(true);
  } finally {
    btn.disabled = false;
    btn.textContent = "✓ Simpan Perubahan";
  }
}

export async function deleteJurnalEntry(jId, syncCallback) {
  const j = state.dbCache.journals[jId];
  const u = state.currentUser;
  if (!j || !u) return;

  if (u.role !== "admin" && !(u.role === "siswa" && j.siswaId === u.id)) {
    showPopupAlert("Akses Ditolak", "Anda tidak memiliki izin untuk menghapus jurnal ini.", "error");
    return;
  }

  const label = u.role === "admin"
    ? `Hapus jurnal milik "${j.siswaName || "-"}" pada tanggal ${j.tanggal || "-"}?`
    : `Yakin ingin menghapus jurnal tanggal ${j.tanggal || "-"} ("${j.kegiatan || "-"}")?`;

  const agreed = await showPopupConfirm("Hapus Data Jurnal?", label, "Ya, Hapus Jurnal");
  if (!agreed) return;

  await dbDelete(`journals/${jId}`);
  showPopupAlert("Jurnal Dihapus", "Data jurnal kegiatan telah dihapus dari database.", "success");
  if (syncCallback) await syncCallback(true);
}

// =========================================================================
// UPLOAD LAPORAN PDF
// =========================================================================
export function handleUploadReportPDF(e, syncCallback) {
  e.preventDefault();
  const u = state.currentUser;
  if (!u || u.role !== "siswa") return;

  const title = document.getElementById("reportTitleInput").value.trim();
  const fileInput = document.getElementById("reportPdfFile");
  const file = fileInput.files[0];

  if (!file) {
    showPopupAlert("File Belum Dipilih", "Silakan pilih dokumen laporan berformat PDF terlebih dahulu.", "error");
    return;
  }
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
    showPopupAlert("Format File Salah", "Hanya file berformat PDF (*.pdf) yang diizinkan untuk diunggah.", "error");
    return;
  }
  const maxBytes = 3 * 1024 * 1024;
  if (file.size > maxBytes) {
    showPopupAlert("Ukuran File Terlalu Besar", `Ukuran file Anda ${(file.size / (1024 * 1024)).toFixed(2)} MB.
Batas maksimal unggah PDF adalah 3.00 MB.`, "error");
    return;
  }

  const btn = document.getElementById("btnUploadPdf");
  btn.disabled = true;
  btn.textContent = "Mengunggah PDF...";

  const reader = new FileReader();
  reader.onload = async function (evt) {
    const base64Data = evt.target.result;
    const nowStr = new Date().toLocaleString("id-ID");
    const sizeKB = Math.round(file.size / 1024);

    const metaPayload = {
      siswaId: u.id, siswaName: u.name, kelas: u.kelas || "-",
      tempat: u.tempat || "-", guru: u.guru || "-",
      title, fileName: file.name, sizeKB, uploadedAt: nowStr
    };

    // Pisahkan reportsMeta (ringan) dan reports (binary PDF) agar daftar tabel tidak memuat PDF!
    await Promise.all([
      dbPut(`reportsMeta/${u.id}`, metaPayload),
      dbPut(`reports/${u.id}`, { ...metaPayload, fileData: base64Data })
    ]);

    fileInput.value = "";
    btn.disabled = false;
    btn.textContent = "⬆ Unggah Laporan PDF";
    showPopupAlert("Laporan PDF Terunggah", `Dokumen "${file.name}" (${sizeKB} KB) berhasil diunggah.`, "success");
    if (syncCallback) await syncCallback(true);
  };
  reader.readAsDataURL(file);
}

// =========================================================================
// ABSENSI REAL-TIME, IZIN/SAKIT & ABSEN SUSULAN
// =========================================================================
function hasCheckedInOnDate(siswaId, isoDate) {
  const directKey = `${siswaId}_${isoDate}_Masuk`;
  if (state.dbCache.attendance && state.dbCache.attendance[directKey]) return true;
  return Object.values(state.dbCache.attendance || {}).some(a =>
    a && a.siswaId === siswaId && a.tanggalIso === isoDate && a.tipe === "Masuk"
  );
}

function evaluateAbsenTimeStatus(tipe, dateObj) {
  const totalMins = getMinutesSinceMidnight(dateObj);
  if (tipe === "Masuk") {
    if (totalMins < JAM_MASUK_MULAI_MENIT) return { allowed: false, statusWaktu: "Belum Dibuka (< 06.00)", isLate: false };
    return { allowed: true, statusWaktu: "Tepat Waktu (≥ 06.00)", isLate: false };
  } else {
    if (totalMins > JAM_PULANG_MAKS_MENIT) return { allowed: true, statusWaktu: "Telat Absen Pulang (> 21.00)", isLate: true };
    return { allowed: true, statusWaktu: "Tepat Waktu (≤ 21.00)", isLate: false };
  }
}

function updateAbsenLiveClock() {
  const now = new Date();
  const dateEl = document.getElementById("absenLiveDate");
  const timeEl = document.getElementById("absenLiveTime");
  const ruleBanner = document.getElementById("absenScheduleRuleBanner");

  if (dateEl) dateEl.textContent = formatTanggalIndonesia(now);
  if (timeEl) timeEl.textContent = formatJamIndonesia(now);

  if (ruleBanner) {
    if (state.pendingAbsenTipe === "Masuk") {
      ruleBanner.className = "p-3 rounded-2xl text-xs leading-snug border bg-emerald-50 border-emerald-200 text-emerald-950";
      ruleBanner.innerHTML = `<strong>Ketentuan Jam Masuk:</strong> Absen masuk dimulai pukul <strong>06.00 WIB</strong>.`;
    } else {
      const evalPulang = evaluateAbsenTimeStatus("Pulang", now);
      if (evalPulang.isLate) {
        ruleBanner.className = "p-3 rounded-2xl text-xs leading-snug border bg-rose-50 border-rose-300 text-rose-900 font-semibold";
        ruleBanner.innerHTML = `⚠ <strong>PERINGATAN TELAT ABSEN PULANG:</strong> Batas maksimal absen pulang adalah pukul <strong>21.00 WIB</strong>. Presensi Anda akan tercatat dengan status <u>Telat Absen Pulang</u>.`;
      } else {
        ruleBanner.className = "p-3 rounded-2xl text-xs leading-snug border bg-amber-50 border-amber-200 text-amber-950";
        ruleBanner.innerHTML = `<strong>Ketentuan Jam Pulang:</strong> Batas maksimal absen pulang adalah pukul <strong>21.00 WIB</strong>.`;
      }
    }
  }
}

export function openAbsenModal(tipe) {
  if (!state.currentUser) return;
  const now = new Date();
  const todayIso = getLocalIsoDate(now);
  const timeCheck = evaluateAbsenTimeStatus(tipe, now);

  if (tipe === "Masuk" && !timeCheck.allowed) {
    showPopupAlert("Absen Masuk Belum Dibuka", `Absen masuk PKL baru dimulai pukul 06.00 WIB.
Waktu perangkat Anda saat ini: ${formatJamIndonesia(now)}.`, "error");
    return;
  }

  if (tipe === "Pulang" && !hasCheckedInOnDate(state.currentUser.id, todayIso)) {
    showPopupAlert("Belum Absen Masuk Hari Ini", `Anda belum melakukan Absen Masuk pada tanggal ${formatTanggalIndonesia(now)}.

Silakan lakukan Absen Masuk terlebih dahulu sebelum dapat melakukan Absen Pulang.`, "error");
    return;
  }

  state.pendingAbsenTipe = tipe;
  state.absenCurrentCoords = null;
  state.absenCompressedPhotoBase64 = "";

  const badge = document.getElementById("absenModalBadge");
  const title = document.getElementById("absenModalTitle");
  const submitBtn = document.getElementById("btnSubmitAbsenFinal");
  const manualInput = document.getElementById("absenManualCoordsInput");
  if (manualInput) manualInput.value = "";

  if (tipe === "Masuk") {
    badge.className = "text-[11px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800";
    badge.textContent = "Presensi Masuk (Mulai 06.00)";
    title.textContent = "Konfirmasi Absen Masuk PKL";
    submitBtn.className = "flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2.5 rounded-xl text-sm shadow-md transition";
  } else {
    badge.className = "text-[11px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800";
    badge.textContent = "Presensi Pulang (Maks 21.00)";
    title.textContent = "Konfirmasi Absen Pulang PKL";
    submitBtn.className = "flex-1 bg-amber-600 hover:bg-amber-700 text-white font-bold py-2.5 rounded-xl text-sm shadow-md transition";
  }

  clearAbsenPhoto();
  updateAbsenLiveClock();
  if (state.absenClockTimer) clearInterval(state.absenClockTimer);
  state.absenClockTimer = setInterval(updateAbsenLiveClock, 1000);

  document.getElementById("absenModal").classList.remove("hidden");
  refreshAbsenLocation();

  if (tipe === "Pulang" && timeCheck.isLate) {
    showPopupAlert("Peringatan: Telat Absen Pulang", `Batas maksimal absen pulang adalah pukul 21.00 WIB.
Waktu saat ini sudah menunjukkan pukul ${formatJamIndonesia(now)}.`, "error");
  }
}

export function closeAbsenModal() {
  if (state.absenClockTimer) {
    clearInterval(state.absenClockTimer);
    state.absenClockTimer = null;
  }
  document.getElementById("absenModal").classList.add("hidden");
}

export function parseManualCoords(rawText) {
  const match = rawText.match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
  const resultEl = document.getElementById("absenGpsResult");
  const coordsText = document.getElementById("absenCoordsText");
  const accText = document.getElementById("absenAccuracyText");
  const mapLink = document.getElementById("absenMapsLink");

  if (match) {
    const lat = Number(parseFloat(match[1]).toFixed(6));
    const lng = Number(parseFloat(match[2]).toFixed(6));
    state.absenCurrentCoords = { lat, lng, accuracy: null };
    resultEl.classList.remove("hidden");
    coordsText.textContent = `${lat}, ${lng}`;
    accText.textContent = "Sumber: Koordinat salinan Google Maps";
    mapLink.href = `https://www.google.com/maps?q=${lat},${lng}`;
  } else {
    state.absenCurrentCoords = null;
    resultEl.classList.add("hidden");
  }
}

export function refreshAbsenLocation() {
  const statusEl = document.getElementById("absenGpsStatus");
  const resultEl = document.getElementById("absenGpsResult");
  const manualBox = document.getElementById("absenManualGpsBox");
  const coordsText = document.getElementById("absenCoordsText");
  const accText = document.getElementById("absenAccuracyText");
  const mapLink = document.getElementById("absenMapsLink");

  resultEl.classList.add("hidden");
  manualBox.classList.add("hidden");
  statusEl.classList.remove("hidden");
  statusEl.className = "text-xs text-violet-800 font-medium";
  statusEl.textContent = "⏳ Sedang mengunci titik koordinat GPS perangkat...";

  if (!navigator.geolocation) {
    statusEl.className = "text-xs text-rose-700 font-semibold";
    statusEl.textContent = "Browser tidak mendukung GPS otomatis. Gunakan mode cadangan di bawah:";
    manualBox.classList.remove("hidden");
    return;
  }

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const lat = Number(pos.coords.latitude.toFixed(6));
      const lng = Number(pos.coords.longitude.toFixed(6));
      const acc = Math.round(pos.coords.accuracy || 0);
      state.absenCurrentCoords = { lat, lng, accuracy: acc };

      statusEl.classList.add("hidden");
      resultEl.classList.remove("hidden");
      coordsText.textContent = `${lat}, ${lng}`;
      accText.textContent = `Akurasi sinyal GPS: ±${acc} meter`;
      mapLink.href = `https://www.google.com/maps?q=${lat},${lng}`;
    },
    () => {
      state.absenCurrentCoords = null;
      statusEl.className = "text-xs text-amber-800 font-semibold leading-snug";
      statusEl.textContent = "⚠ Akses GPS otomatis dibatasi. Silakan tempel koordinat dari aplikasi Google Maps:";
      manualBox.classList.remove("hidden");
    },
    { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
  );
}

export function clearAbsenPhoto() {
  state.absenCompressedPhotoBase64 = "";
  const input = document.getElementById("absenPhotoInput");
  if (input) input.value = "";
  document.getElementById("absenPhotoPreviewBox").classList.add("hidden");
  document.getElementById("absenPhotoPreview").src = "";
}

export function handleAbsenPhotoChange(e) {
  const file = e.target.files[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    showPopupAlert("Format Tidak Valid", "Harap ambil atau pilih file foto gambar.", "error");
    clearAbsenPhoto();
    return;
  }

  const reader = new FileReader();
  reader.onload = function (evt) {
    const img = new Image();
    img.onload = function () {
      const now = new Date();
      const stampLine1 = `${formatTanggalIndonesia(now)} • ${formatJamIndonesia(now)}`;
      const stampLine2 = state.absenCurrentCoords
        ? `GPS: ${state.absenCurrentCoords.lat}, ${state.absenCurrentCoords.lng} | ${state.currentUser ? state.currentUser.name : ""}`
        : `Lokasi: ${state.currentUser ? state.currentUser.tempat : "-"} | ${state.currentUser ? state.currentUser.name : ""}`;

      state.absenCompressedPhotoBase64 = compressImageCanvas(img, 360, 0.45, [
        { text: stampLine1, bg: "rgba(15, 23, 42, 0.80)" },
        { text: stampLine2, color: "#fde047" }
      ]);

      document.getElementById("absenPhotoPreview").src = state.absenCompressedPhotoBase64;
      document.getElementById("absenPhotoWatermarkInfo").textContent = `${stampLine1} | ${stampLine2}`;
      document.getElementById("absenPhotoPreviewBox").classList.remove("hidden");
    };
    img.src = evt.target.result;
  };
  reader.readAsDataURL(file);
}

export async function submitAbsenWithProof(e, syncCallback) {
  e.preventDefault();
  const u = state.currentUser;
  if (!u) return;

  const now = new Date();
  const isoDate = getLocalIsoDate(now);
  const timeCheck = evaluateAbsenTimeStatus(state.pendingAbsenTipe, now);

  if (state.pendingAbsenTipe === "Masuk" && !timeCheck.allowed) {
    closeAbsenModal();
    showPopupAlert("Absen Masuk Belum Dibuka", `Absen masuk PKL baru dimulai pukul 06.00 WIB.`, "error");
    return;
  }

  if (state.pendingAbsenTipe === "Pulang" && !hasCheckedInOnDate(u.id, isoDate)) {
    closeAbsenModal();
    showPopupAlert("Belum Absen Masuk Hari Ini", "Anda tidak dapat menyimpan Absen Pulang karena belum tercatat Absen Masuk hari ini.", "error");
    return;
  }

  if (!state.absenCompressedPhotoBase64) {
    showPopupAlert("Foto Bukti Wajib Diisi", "Silakan ambil foto bukti kehadiran terlebih dahulu sebelum menyimpan absen.", "error");
    return;
  }

  if (!state.absenCurrentCoords) {
    const lanjutTanpaGps = await showPopupConfirm(
      "Koordinat GPS Belum Terisi",
      "Titik koordinat lokasi belum terdeteksi. Tetap simpan absen hanya dengan Tanggal/Waktu & Foto Bukti?",
      "Ya, Tetap Simpan",
      "warning"
    );
    if (!lanjutTanpaGps) return;
  }

  const btn = document.getElementById("btnSubmitAbsenFinal");
  btn.disabled = true;
  btn.textContent = "Menyimpan Bukti Absen...";

  try {
    const tanggalText = formatTanggalIndonesia(now);
    const jamText = formatJamIndonesia(now);
    const key = `${u.id}_${isoDate}_${state.pendingAbsenTipe}`;

    await dbPut(`attendance/${key}`, {
      siswaId: u.id, nama: u.name, kelas: u.kelas || "-",
      tempat: u.tempat || "-", guru: u.guru || "-",
      tipe: state.pendingAbsenTipe,
      statusWaktu: timeCheck.statusWaktu,
      isLate: timeCheck.isLate,
      metode: "GPS Real-Time",
      tanggalIso: isoDate, tanggalText, jamText,
      waktu: `${tanggalText}, ${jamText}`,
      lat: state.absenCurrentCoords ? state.absenCurrentCoords.lat : null,
      lng: state.absenCurrentCoords ? state.absenCurrentCoords.lng : null,
      accuracy: state.absenCurrentCoords ? state.absenCurrentCoords.accuracy : null,
      photoData: state.absenCompressedPhotoBase64
    });

    closeAbsenModal();
    if (state.pendingAbsenTipe === "Pulang" && timeCheck.isLate) {
      showPopupAlert("Telat Absen Pulang Tercatat", `Anda absen pulang pukul ${jamText} (melewati pukul 21.00 WIB).`, "error");
    } else {
      showPopupAlert(`Absen ${state.pendingAbsenTipe} Tercatat`, `Tanggal: ${tanggalText}
Waktu: ${jamText}
Status: ${timeCheck.statusWaktu}`, "success");
    }
    if (syncCallback) await syncCallback(true);
  } finally {
    btn.disabled = false;
    btn.textContent = "✓ Simpan Bukti Absen";
  }
}

// Izin / Sakit Modal
export function openIzinSakitModal() {
  clearIzinSakitPhoto();
  document.getElementById("izinSakitTipe").value = "Sakit";
  document.getElementById("izinSakitDate").valueAsDate = new Date();
  document.getElementById("izinSakitReason").value = "";
  document.getElementById("izinSakitModal").classList.remove("hidden");
}

export function closeIzinSakitModal() {
  document.getElementById("izinSakitModal").classList.add("hidden");
}

export function clearIzinSakitPhoto() {
  state.izinSakitPhotoBase64 = "";
  const input = document.getElementById("izinSakitPhotoInput");
  if (input) input.value = "";
  document.getElementById("izinSakitPhotoPreviewBox").classList.add("hidden");
  document.getElementById("izinSakitPhotoPreview").src = "";
}

export function refreshIzinSakitWatermark() {
  const tipe = document.getElementById("izinSakitTipe").value;
  const isoDate = document.getElementById("izinSakitDate").value;
  if (!isoDate) return;
  const [y, m, d] = isoDate.split("-").map(Number);
  const dateObj = new Date(y, m - 1, d);
  const infoEl = document.getElementById("izinSakitWatermarkInfo");
  if (infoEl) infoEl.textContent = `BUKTI ${tipe.toUpperCase()}: ${formatTanggalIndonesia(dateObj)} | ${state.currentUser ? state.currentUser.name : ""}`;
}

export function handleIzinSakitPhotoChange(e) {
  const file = e.target.files[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    showPopupAlert("Format Tidak Valid", "Harap unggah file foto gambar (JPG/PNG).", "error");
    clearIzinSakitPhoto();
    return;
  }

  const tipe = document.getElementById("izinSakitTipe").value;
  const isoDate = document.getElementById("izinSakitDate").value || getLocalIsoDate(new Date());
  const [y, m, d] = isoDate.split("-").map(Number);
  const dateObj = new Date(y, m - 1, d);

  const reader = new FileReader();
  reader.onload = function (evt) {
    const img = new Image();
    img.onload = function () {
      const stampLine1 = `SURAT KETERANGAN ${tipe.toUpperCase()} • ${formatTanggalIndonesia(dateObj)}`;
      const stampLine2 = `${state.currentUser ? state.currentUser.name : ""} (${state.currentUser ? state.currentUser.kelas : ""})`;

      state.izinSakitPhotoBase64 = compressImageCanvas(img, 380, 0.45, [
        { text: stampLine1, bg: "rgba(136, 19, 55, 0.85)" },
        { text: stampLine2, color: "#fecdd3" }
      ]);

      document.getElementById("izinSakitPhotoPreview").src = state.izinSakitPhotoBase64;
      document.getElementById("izinSakitWatermarkInfo").textContent = `${stampLine1} | ${stampLine2}`;
      document.getElementById("izinSakitPhotoPreviewBox").classList.remove("hidden");
    };
    img.src = evt.target.result;
  };
  reader.readAsDataURL(file);
}

export async function submitIzinSakitAbsen(e, syncCallback) {
  e.preventDefault();
  const u = state.currentUser;
  if (!u) return;

  const tipe = document.getElementById("izinSakitTipe").value;
  const isoDate = document.getElementById("izinSakitDate").value;
  const reason = document.getElementById("izinSakitReason").value.trim();

  if (!state.izinSakitPhotoBase64) {
    showPopupAlert("Foto Bukti Wajib Diunggah", "Silakan unggah foto surat keterangan terlebih dahulu.", "error");
    return;
  }

  const [y, m, d] = isoDate.split("-").map(Number);
  const dateObj = new Date(y, m - 1, d);
  const tanggalText = formatTanggalIndonesia(dateObj);
  const nowTime = formatJamIndonesia(new Date());
  const key = `${u.id}_${isoDate}_${tipe}`;

  const btn = document.getElementById("btnSubmitIzinSakit");
  btn.disabled = true;
  btn.textContent = "Menyimpan...";

  try {
    await dbPut(`attendance/${key}`, {
      siswaId: u.id, nama: u.name, kelas: u.kelas || "-",
      tempat: u.tempat || "-", guru: u.guru || "-",
      tipe, statusWaktu: `Keterangan ${tipe}`, isLate: false,
      metode: `Manual (${tipe})`, catatanSusulan: reason,
      tanggalIso: isoDate, tanggalText, jamText: nowTime,
      waktu: `${tanggalText} (Dilaporkan ${nowTime})`,
      lat: null, lng: null, accuracy: null,
      photoData: state.izinSakitPhotoBase64
    });

    closeIzinSakitModal();
    showPopupAlert(`Keterangan ${tipe} Tersimpan`, `Tanggal: ${tanggalText}
Alasan: ${reason}`, "success");
    if (syncCallback) await syncCallback(true);
  } finally {
    btn.disabled = false;
    btn.textContent = "✓ Simpan Keterangan";
  }
}

// Absen Susulan Modal
export function onManualReasonSelectChange() {
  const selectEl = document.getElementById("manualAbsenReasonSelect");
  const otherBox = document.getElementById("manualAbsenOtherReasonBox");
  const otherInput = document.getElementById("manualAbsenOtherReasonInput");
  if (!selectEl || !otherBox || !otherInput) return;

  if (selectEl.value === "Lainnya") {
    otherBox.classList.remove("hidden");
    otherInput.required = true;
    otherInput.focus();
  } else {
    otherBox.classList.add("hidden");
    otherInput.required = false;
    otherInput.value = "";
  }
}

export function openManualAbsenModal() {
  clearManualAbsenPhoto();
  const todayIso = getLocalIsoDate(new Date());
  const dateInput = document.getElementById("manualAbsenDateInput");
  dateInput.min = "2026-12-01";
  dateInput.max = todayIso;
  dateInput.value = todayIso;

  const hintEl = document.getElementById("manualAbsenDateHint");
  if (hintEl) hintEl.textContent = `Batas tanggal yang diizinkan: 1 Des 2026 s.d. ${formatIndoShortDate(todayIso)} (Hari ini).`;

  document.getElementById("manualAbsenTipe").value = "Masuk";
  document.getElementById("manualAbsenTime").value = "07:30";
  document.getElementById("manualAbsenReasonSelect").value = "Masalah Teknis";
  onManualReasonSelectChange();
  document.getElementById("manualAbsenModal").classList.remove("hidden");
}

export function validateManualSusulanDate() {
  const dateInput = document.getElementById("manualAbsenDateInput");
  if (!dateInput) return true;
  const todayIso = getLocalIsoDate(new Date());
  dateInput.max = todayIso;

  if (dateInput.value && dateInput.value > todayIso) {
    dateInput.value = todayIso;
    showPopupAlert("Tanggal Tidak Diizinkan", `Absen susulan tidak boleh menggunakan tanggal di hari berikutnya.
Tanggal otomatis disesuaikan ke hari ini (${formatIndoShortDate(todayIso)}).`, "error");
    return false;
  }
  return true;
}

export function closeManualAbsenModal() {
  document.getElementById("manualAbsenModal").classList.add("hidden");
}

export function onManualTipeChange() {
  const tipe = document.getElementById("manualAbsenTipe").value;
  document.getElementById("manualAbsenTime").value = (tipe === "Masuk") ? "07:30" : "16:00";
  refreshManualPhotoWatermark();
}

export function clearManualAbsenPhoto() {
  state.manualSusulanPhotoBase64 = "";
  const input = document.getElementById("manualAbsenPhotoInput");
  if (input) input.value = "";
  document.getElementById("manualAbsenPhotoPreviewBox").classList.add("hidden");
  document.getElementById("manualAbsenPhotoPreview").src = "";
}

export function refreshManualPhotoWatermark() {
  const isoDate = document.getElementById("manualAbsenDateInput").value;
  if (!isoDate) return;
  const jamVal = document.getElementById("manualAbsenTime").value || "07:30";
  const [y, m, d] = isoDate.split("-").map(Number);
  const dateObj = new Date(y, m - 1, d);
  const infoEl = document.getElementById("manualAbsenWatermarkInfo");
  if (infoEl) infoEl.textContent = `SUSULAN: ${formatTanggalIndonesia(dateObj)} • ${jamVal}:00 WIB`;
}

export function handleManualAbsenPhotoChange(e) {
  const file = e.target.files[0];
  if (!file || !file.type.startsWith("image/")) return;

  const isoDate = document.getElementById("manualAbsenDateInput").value || getLocalIsoDate(new Date());
  const jamVal = document.getElementById("manualAbsenTime").value || "07:30";
  const [y, m, d] = isoDate.split("-").map(Number);
  const dateObj = new Date(y, m - 1, d);

  const reader = new FileReader();
  reader.onload = function (evt) {
    const img = new Image();
    img.onload = function () {
      const stampLine1 = `ABSEN SUSULAN: ${formatTanggalIndonesia(dateObj)} • ${jamVal}:00 WIB`;
      state.manualSusulanPhotoBase64 = compressImageCanvas(img, 360, 0.45, [
        { text: stampLine1, bg: "rgba(30, 27, 75, 0.82)" }
      ]);
      document.getElementById("manualAbsenPhotoPreview").src = state.manualSusulanPhotoBase64;
      document.getElementById("manualAbsenWatermarkInfo").textContent = stampLine1;
      document.getElementById("manualAbsenPhotoPreviewBox").classList.remove("hidden");
    };
    img.src = evt.target.result;
  };
  reader.readAsDataURL(file);
}

export async function submitManualSusulanAbsen(e, syncCallback) {
  e.preventDefault();
  const u = state.currentUser;
  if (!u) return;

  const todayIso = getLocalIsoDate(new Date());
  const isoDate = document.getElementById("manualAbsenDateInput").value;
  if (!isoDate) {
    showPopupAlert("Tanggal Wajib Dipilih", "Silakan pilih tanggal absen susulan terlebih dahulu.", "error");
    return;
  }
  if (isoDate > todayIso) {
    showPopupAlert("Tanggal Tidak Valid", `Absen susulan tidak boleh memilih tanggal di hari berikutnya.
Maksimal tanggal yang diizinkan adalah hari ini (${formatIndoShortDate(todayIso)}).`, "error");
    return;
  }
  if (isoDate < "2026-12-01") {
    showPopupAlert("Tanggal Tidak Valid", "Tanggal absen susulan minimal mulai 1 Desember 2026.", "error");
    return;
  }

  const tipe = document.getElementById("manualAbsenTipe").value;
  const jamVal = document.getElementById("manualAbsenTime").value || "07:30";
  const [hh, mm] = jamVal.split(":").map(Number);
  const totalMins = (hh * 60) + (mm || 0);

  if (tipe === "Masuk" && totalMins < JAM_MASUK_MULAI_MENIT) {
    showPopupAlert("Jam Masuk Tidak Valid", "Absen masuk PKL dimulai pukul 06.00 WIB.", "error");
    return;
  }

  if (tipe === "Pulang" && !hasCheckedInOnDate(u.id, isoDate)) {
    const [y, m, d] = isoDate.split("-").map(Number);
    const tglLabel = formatTanggalIndonesia(new Date(y, m - 1, d));
    showPopupAlert("Belum Ada Absen Masuk", `Anda belum memiliki catatan Absen Masuk pada ${tglLabel}.

Silakan simpan Absen Masuk terlebih dahulu sebelum menginput Absen Pulang.`, "error");
    return;
  }

  const reasonSelect = document.getElementById("manualAbsenReasonSelect").value;
  const otherReason = document.getElementById("manualAbsenOtherReasonInput").value.trim();
  if (reasonSelect === "Lainnya" && !otherReason) {
    showPopupAlert("Alasan Wajib Diisi", "Silakan ketik alasan absen susulan pada kotak isian yang tersedia.", "error");
    document.getElementById("manualAbsenOtherReasonInput").focus();
    return;
  }

  const note = reasonSelect === "Lainnya" ? `Lainnya: ${otherReason}` : reasonSelect;
  const isLatePulang = (tipe === "Pulang" && totalMins > JAM_PULANG_MAKS_MENIT);
  const statusWaktu = tipe === "Masuk"
    ? "Tepat Waktu (≥ 06.00)"
    : (isLatePulang ? "Telat Absen Pulang (> 21.00)" : "Tepat Waktu (≤ 21.00)");

  const [y, m, d] = isoDate.split("-").map(Number);
  const dateObj = new Date(y, m - 1, d);
  const tanggalText = formatTanggalIndonesia(dateObj);
  const jamText = `${jamVal}:00 WIB`;
  const key = `${u.id}_${isoDate}_${tipe}`;

  const btn = document.getElementById("btnSubmitManualAbsen");
  btn.disabled = true;
  btn.textContent = "Menyimpan...";

  try {
    await dbPut(`attendance/${key}`, {
      siswaId: u.id, nama: u.name, kelas: u.kelas || "-",
      tempat: u.tempat || "-", guru: u.guru || "-",
      tipe, statusWaktu, isLate: isLatePulang,
      metode: "Manual Susulan", catatanSusulan: note,
      tanggalIso: isoDate, tanggalText, jamText,
      waktu: `${tanggalText}, ${jamText}`,
      lat: null, lng: null, accuracy: null,
      photoData: state.manualSusulanPhotoBase64 || ""
    });

    closeManualAbsenModal();
    showPopupAlert(
      isLatePulang ? "Telat Absen Pulang Tercatat" : "Absen Susulan Tersimpan",
      `Absen ${tipe} tanggal ${tanggalText} (${jamText})
Keterangan: ${note}`,
      isLatePulang ? "error" : "success"
    );
    if (syncCallback) await syncCallback(true);
  } finally {
    btn.disabled = false;
    btn.textContent = "✓ Simpan Absen";
  }
}

export function openPhotoViewer(attKey) {
  const item = state.dbCache.attendance[attKey];
  if (!item || !item.photoData) return;
  document.getElementById("photoViewerTitle").textContent = `Bukti ${item.tipe} — ${item.nama || "-"}`;
  document.getElementById("photoViewerSub").textContent = `${item.waktu || "-"} • ${item.tempat || "-"}`;
  document.getElementById("photoViewerImg").src = item.photoData;

  const mapBtn = document.getElementById("photoViewerMapBtn");
  if (item.lat != null && item.lng != null) {
    mapBtn.href = `https://www.google.com/maps?q=${item.lat},${item.lng}`;
    mapBtn.classList.remove("hidden");
  } else {
    mapBtn.classList.add("hidden");
  }
  document.getElementById("photoViewerModal").classList.remove("hidden");
}

export function openJurnalPhotoViewer(jId) {
  const j = state.dbCache.journals[jId];
  if (!j || !j.photoData) return;
  document.getElementById("photoViewerTitle").textContent = `Dokumentasi Jurnal — ${j.siswaName || "-"}`;
  document.getElementById("photoViewerSub").textContent = `Tanggal: ${j.tanggal || "-"} • ${j.kegiatan || "-"}`;
  document.getElementById("photoViewerImg").src = j.photoData;
  document.getElementById("photoViewerMapBtn").classList.add("hidden");
  document.getElementById("photoViewerModal").classList.remove("hidden");
}

export function closePhotoViewer() {
  document.getElementById("photoViewerModal").classList.add("hidden");
  document.getElementById("photoViewerImg").src = "";
}
