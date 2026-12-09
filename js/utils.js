// =========================================================================
// UTILITAS UI, KOMPRESI GAMBAR, FILTER TANGGAL & EKSPOR/IMPORT EXCEL
// =========================================================================
import { PAGE_SIZE, state } from './config.js';
import { dbGet, dbPatch, invalidateUsersCache } from './firebase.js';

export function getInitials(name) {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function getLocalIsoDate(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatTanggalIndonesia(dateObj) {
  return dateObj.toLocaleDateString("id-ID", {
    weekday: "long", day: "numeric", month: "long", year: "numeric"
  });
}

export function formatJamIndonesia(dateObj) {
  return dateObj.toLocaleTimeString("id-ID", {
    hour: "2-digit", minute: "2-digit", second: "2-digit"
  }) + " WIB";
}

export function formatIndoShortDate(isoStr) {
  if (!isoStr || !/^\d{4}-\d{2}-\d{2}$/.test(isoStr)) return isoStr || "-";
  const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const [y, m, d] = isoStr.split("-");
  return `${Number(d)} ${months[Number(m) - 1] || m} ${y}`;
}

export function getMinutesSinceMidnight(dateObj) {
  return dateObj.getHours() * 60 + dateObj.getMinutes();
}

// Kompresi Gambar Ultra-Ringan (~12-18 KB) untuk hemat kuota Firebase
export function compressImageCanvas(img, maxWidth = 360, quality = 0.45, watermarkLines = []) {
  const scale = img.width > maxWidth ? (maxWidth / img.width) : 1;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);

  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  if (watermarkLines.length > 0) {
    const barHeight = watermarkLines.length === 1 ? 24 : 32;
    ctx.fillStyle = watermarkLines[0].bg || "rgba(15, 23, 42, 0.80)";
    ctx.fillRect(0, canvas.height - barHeight, canvas.width, barHeight);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 9px sans-serif";
    ctx.fillText(watermarkLines[0].text, 6, canvas.height - (watermarkLines.length === 1 ? 8 : 18));
    if (watermarkLines[1]) {
      ctx.fillStyle = watermarkLines[1].color || "#fde047";
      ctx.font = "8px monospace";
      ctx.fillText(watermarkLines[1].text, 6, canvas.height - 5);
    }
  }
  return canvas.toDataURL("image/jpeg", quality);
}

export function showPopupAlert(title, message, type = "info") {
  const modal = document.getElementById("customAlertModal");
  const icon = document.getElementById("customAlertIcon");
  const titleEl = document.getElementById("customAlertTitle");
  const msgEl = document.getElementById("customAlertMessage");
  const btn = document.getElementById("customAlertBtn");

  titleEl.textContent = title;
  msgEl.textContent = message;

  if (type === "error") {
    icon.className = "mx-auto w-12 h-12 rounded-2xl flex items-center justify-center text-2xl font-bold bg-rose-100 text-rose-600";
    icon.textContent = "!";
    btn.className = "w-full bg-rose-600 hover:bg-rose-700 text-white font-semibold py-2.5 rounded-xl text-sm";
  } else if (type === "success") {
    icon.className = "mx-auto w-12 h-12 rounded-2xl flex items-center justify-center text-2xl font-bold bg-emerald-100 text-emerald-600";
    icon.textContent = "✓";
    btn.className = "w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-2.5 rounded-xl text-sm";
  } else {
    icon.className = "mx-auto w-12 h-12 rounded-2xl flex items-center justify-center text-2xl font-bold bg-violet-100 text-violet-700";
    icon.textContent = "i";
    btn.className = "w-full bg-violet-600 hover:bg-violet-700 text-white font-semibold py-2.5 rounded-xl text-sm";
  }
  modal.classList.remove("hidden");
}

export function closeCustomAlert() {
  document.getElementById("customAlertModal").classList.add("hidden");
}

export function showPopupConfirm(title, message, yesLabel = "Ya, Hapus Data", variant = "danger") {
  return new Promise((resolve) => {
    const modal = document.getElementById("customConfirmModal");
    const icon = document.getElementById("customConfirmIcon");
    document.getElementById("customConfirmTitle").textContent = title;
    document.getElementById("customConfirmMessage").textContent = message;
    const yesBtn = document.getElementById("customConfirmYesBtn");
    const noBtn = document.getElementById("customConfirmNoBtn");
    yesBtn.textContent = yesLabel;

    if (variant === "warning") {
      icon.className = "w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center text-xl font-bold shrink-0";
      yesBtn.className = "flex-1 bg-violet-600 hover:bg-violet-700 text-white font-semibold py-2.5 rounded-xl text-sm";
    } else {
      icon.className = "w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center text-xl font-bold shrink-0";
      yesBtn.className = "flex-1 bg-rose-600 hover:bg-rose-700 text-white font-semibold py-2.5 rounded-xl text-sm";
    }

    const cleanup = (result) => {
      modal.classList.add("hidden");
      yesBtn.onclick = null;
      noBtn.onclick = null;
      resolve(result);
    };
    yesBtn.onclick = () => cleanup(true);
    noBtn.onclick = () => cleanup(false);
    modal.classList.remove("hidden");
  });
}

export function showPopupPrompt(defaultValue = "", options = {}) {
  return new Promise((resolve) => {
    const modal = document.getElementById("customPromptModal");
    document.getElementById("customPromptTitle").textContent = options.title || "Catatan Bimbingan";
    document.getElementById("customPromptDesc").textContent = options.desc || "Tambahkan catatan (opsional):";
    const input = document.getElementById("customPromptInput");
    input.placeholder = options.placeholder || "";
    const okBtn = document.getElementById("customPromptOkBtn");
    const cancelBtn = document.getElementById("customPromptCancelBtn");
    okBtn.textContent = options.okLabel || "Simpan";
    input.value = defaultValue;

    const cleanup = (val) => {
      modal.classList.add("hidden");
      okBtn.onclick = null;
      cancelBtn.onclick = null;
      resolve(val);
    };
    okBtn.onclick = () => cleanup(input.value);
    cancelBtn.onclick = () => cleanup(null);
    modal.classList.remove("hidden");
    input.focus();
  });
}

export function renderPaginationControls(containerId, section, totalItems, currentPage, customPageSize = PAGE_SIZE) {
  const el = document.getElementById(containerId);
  if (!el) return;
  const totalPages = Math.max(1, Math.ceil(totalItems / customPageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIdx = totalItems === 0 ? 0 : ((safePage - 1) * customPageSize) + 1;
  const endIdx = Math.min(totalItems, safePage * customPageSize);

  el.innerHTML = `
    <span class="text-slate-500 font-medium"><strong>${startIdx}–${endIdx}</strong> dari <strong>${totalItems}</strong> (${customPageSize}/hal)</span>
    <div class="flex items-center gap-1.5">
      <button type="button" ${safePage <= 1 ? "disabled" : `onclick="changePage('${section}', ${safePage - 1})"`} class="px-2.5 py-1 rounded-xl border border-slate-200 bg-white font-semibold text-slate-700 disabled:opacity-40 hover:bg-slate-50">
        ←
      </button>
      <span class="px-2.5 py-1 font-bold text-violet-700 bg-violet-50 rounded-xl">${safePage}/${totalPages}</span>
      <button type="button" ${safePage >= totalPages ? "disabled" : `onclick="changePage('${section}', ${safePage + 1})"`} class="px-2.5 py-1 rounded-xl border border-slate-200 bg-white font-semibold text-slate-700 disabled:opacity-40 hover:bg-slate-50">
        →
      </button>
    </div>
  `;
}

export function renderAbsenBadgeWithTimeStatus(a) {
  let badgeClass = "bg-amber-50 text-amber-700 border border-amber-200";
  if (a.tipe === "Masuk") badgeClass = "bg-emerald-50 text-emerald-700 border border-emerald-200";
  else if (a.tipe === "Sakit") badgeClass = "bg-rose-50 text-rose-700 border border-rose-200";
  else if (a.tipe === "Izin" || a.tipe === "Dispensasi") badgeClass = "bg-violet-50 text-violet-700 border border-violet-200";

  const typeBadge = `<span class="px-2.5 py-0.5 rounded-lg text-[11px] font-bold ${badgeClass}">${a.tipe}</span>`;
  if (a.isLate || (a.statusWaktu && a.statusWaktu.toLowerCase().includes("telat"))) {
    return `<div class="space-y-1">
      ${typeBadge}
      <div><span class="inline-block px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-rose-100 text-rose-800">⚠ Telat Absen Pulang</span></div>
    </div>`;
  }
  return typeBadge;
}

export function renderLocationCellHTML(a) {
  if (a.lat != null && a.lng != null) {
    return `<div class="space-y-0.5">
      <a href="https://www.google.com/maps?q=${a.lat},${a.lng}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 text-[11px] font-bold text-violet-700 hover:underline">
        📍 ${a.lat}, ${a.lng}
      </a>
      ${a.accuracy ? `<p class="text-[10px] text-slate-400">Akurasi ±${a.accuracy}m</p>` : ""}
    </div>`;
  }
  if (a.tipe === "Sakit" || a.tipe === "Izin" || a.tipe === "Dispensasi") {
    return `<div class="space-y-0.5">
      <span class="inline-block px-2 py-0.5 rounded-lg text-[10px] font-bold bg-rose-50 text-rose-700">🏥 Keterangan ${a.tipe}</span>
      ${a.catatanSusulan ? `<p class="text-[11px] text-slate-600">${a.catatanSusulan}</p>` : ""}
    </div>`;
  }
  if (a.metode && a.metode.includes("Susulan")) {
    return `<div class="space-y-0.5">
      <span class="inline-block px-2 py-0.5 rounded-lg text-[10px] font-bold bg-violet-50 text-violet-700">📝 Absen Susulan</span>
      ${a.catatanSusulan ? `<p class="text-[11px] text-slate-500">${a.catatanSusulan}</p>` : ""}
    </div>`;
  }
  return `<span class="text-[11px] text-slate-400 italic">-</span>`;
}

export function renderPhotoCellHTML(attKey, a) {
  if (a.photoData) {
    return `<button type="button" onclick="openPhotoViewer('${attKey}')" class="inline-flex items-center gap-1 bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200/70 text-[11px] font-bold px-2.5 py-1 rounded-lg transition">
      <i class="fa-regular fa-image"></i> Lihat Foto
    </button>`;
  }
  return `<span class="text-slate-300">-</span>`;
}

export function renderJurnalPhotoCellHTML(j) {
  if (j.photoData) {
    return `<button type="button" onclick="openJurnalPhotoViewer('${j.id}')" class="inline-flex items-center gap-1 bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200/70 text-[11px] font-bold px-2.5 py-1 rounded-lg transition">
      <i class="fa-regular fa-image"></i> Foto
    </button>`;
  }
  return `<span class="text-slate-300">-</span>`;
}

export function renderAttendanceProgressHTML(hadirCount) {
  const pct = Math.min(100, Math.round((hadirCount / 60) * 100));
  let barColor = "bg-emerald-500";
  if (pct < 40) barColor = "bg-rose-500";
  else if (pct < 75) barColor = "bg-amber-400";
  return `
    <div class="w-28">
      <div class="flex justify-between text-[11px] font-bold text-slate-600 mb-1">
        <span>${hadirCount} Hari</span>
        <span class="text-slate-400 font-medium">${pct}%</span>
      </div>
      <div class="w-full bg-slate-100 rounded-full h-1.5">
        <div class="${barColor} h-1.5 rounded-full" style="width: ${pct}%"></div>
      </div>
    </div>
  `;
}

export function renderGradePillHTML(val) {
  if (val === "-" || val == null) {
    return `<span class="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 text-slate-500">-</span>`;
  }
  const num = Number(val);
  if (num >= 80) return `<span class="px-2.5 py-1 rounded-lg text-[11px] font-extrabold bg-emerald-50 text-emerald-600 border border-emerald-200/60">${val}</span>`;
  if (num >= 70) return `<span class="px-2.5 py-1 rounded-lg text-[11px] font-extrabold bg-amber-50 text-amber-600 border border-amber-200/60">${val}</span>`;
  return `<span class="px-2.5 py-1 rounded-lg text-[11px] font-extrabold bg-rose-50 text-rose-600 border border-rose-200/60">${val}</span>`;
}

export function renderReportActionCell(siswaId) {
  const meta = state.dbCache.reportsMeta[siswaId];
  if (!meta || !meta.fileName) {
    return `<span class="text-[11px] text-slate-400">Belum Unggah</span>`;
  }
  return `
    <div class="inline-flex flex-col items-center">
      <button onclick="downloadStudentPDF('${siswaId}')" class="bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200/70 font-bold text-[11px] px-2.5 py-1 rounded-lg transition">
        📄 Unduh PDF
      </button>
      <span class="text-[10px] text-slate-400 mt-0.5">${meta.sizeKB || 0} KB</span>
    </div>
  `;
}

export async function downloadStudentPDF(siswaId) {
  const rep = await dbGet(`reports/${siswaId}`);
  if (!rep || !rep.fileData) {
    showPopupAlert("File Tidak Ditemukan", "Siswa ini belum mengunggah file laporan PDF.", "error");
    return;
  }
  const link = document.createElement("a");
  link.href = rep.fileData;
  link.download = rep.fileName || `Laporan_PKL_${siswaId}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

// Period Date Filters
export function getCurrentIsoWeekString(dateObj = new Date()) {
  const tmp = new Date(Date.UTC(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((tmp - yearStart) / 86400000) + 1) / 7);
  return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export function getIsoWeekRange(weekStr) {
  const match = /^(\d{4})-W(\d{2})$/.exec(weekStr || "");
  if (!match) return null;
  const year = Number(match[1]);
  const week = Number(match[2]);
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const mondayWeek1 = new Date(jan4);
  mondayWeek1.setUTCDate(jan4.getUTCDate() - jan4Day + 1);
  const start = new Date(mondayWeek1);
  start.setUTCDate(mondayWeek1.getUTCDate() + (week - 1) * 7);
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 6);
  const fmt = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  return { start: fmt(start), end: fmt(end) };
}

export function getAttendanceIsoDate(a, attKey = "") {
  if (a && typeof a.tanggalIso === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.tanggalIso)) return a.tanggalIso;
  if (attKey) {
    const keyMatch = /(\d{4}-\d{2}-\d{2})/.exec(attKey);
    if (keyMatch) return keyMatch[1];
  }
  if (a && typeof a.waktu === "string") {
    const isoMatch = /(\d{4}-\d{2}-\d{2})/.exec(a.waktu);
    if (isoMatch) return isoMatch[1];
    const idMatch = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(a.waktu);
    if (idMatch) return `${idMatch[3]}-${idMatch[2].padStart(2, "0")}-${idMatch[1].padStart(2, "0")}`;
  }
  return "";
}

export function onAbsenPeriodModeChange(prefix) {
  const mode = document.getElementById(`${prefix}AbsenPeriodMode`)?.value || "all";
  const now = new Date();
  const todayIso = getLocalIsoDate(now);

  document.getElementById(`${prefix}AbsenWrapHarian`)?.classList.toggle("hidden", mode !== "harian");
  document.getElementById(`${prefix}AbsenWrapMingguan`)?.classList.toggle("hidden", mode !== "mingguan");
  document.getElementById(`${prefix}AbsenWrapBulanan`)?.classList.toggle("hidden", mode !== "bulanan");
  document.getElementById(`${prefix}AbsenWrapKustom`)?.classList.toggle("hidden", mode !== "kustom");

  if (mode === "harian") {
    const el = document.getElementById(`${prefix}AbsenDateDay`);
    if (el && !el.value) el.value = todayIso;
  } else if (mode === "mingguan") {
    const el = document.getElementById(`${prefix}AbsenDateWeek`);
    if (el && !el.value) el.value = getCurrentIsoWeekString(now);
  } else if (mode === "bulanan") {
    const el = document.getElementById(`${prefix}AbsenDateMonth`);
    if (el && !el.value) el.value = todayIso.slice(0, 7);
  } else if (mode === "kustom") {
    const sEl = document.getElementById(`${prefix}AbsenDateStart`);
    const eEl = document.getElementById(`${prefix}AbsenDateEnd`);
    if (sEl && !sEl.value) sEl.value = `${todayIso.slice(0, 7)}-01`;
    if (eEl && !eEl.value) eEl.value = todayIso;
  }
}

export function resetAbsenDateFilter(prefix) {
  const modeEl = document.getElementById(`${prefix}AbsenPeriodMode`);
  if (modeEl) modeEl.value = "all";
  ["DateDay", "DateWeek", "DateMonth", "DateStart", "DateEnd"].forEach(suffix => {
    const el = document.getElementById(`${prefix}Absen${suffix}`);
    if (el) el.value = "";
  });
  onAbsenPeriodModeChange(prefix);
}

export function resolveAbsenDateRange(prefix) {
  const mode = document.getElementById(`${prefix}AbsenPeriodMode`)?.value || "all";
  if (mode === "all") return { mode, start: "", end: "", label: "Semua Data", fileTag: "Semua" };
  if (mode === "harian") {
    const day = document.getElementById(`${prefix}AbsenDateDay`)?.value || "";
    return { mode, start: day, end: day, label: day ? `Harian: ${formatIndoShortDate(day)}` : "Harian", fileTag: day ? `Harian_${day}` : "Harian" };
  }
  if (mode === "mingguan") {
    const weekVal = document.getElementById(`${prefix}AbsenDateWeek`)?.value || "";
    const range = getIsoWeekRange(weekVal);
    if (range) {
      return { mode, start: range.start, end: range.end, label: `Mingguan (${weekVal}): ${formatIndoShortDate(range.start)} – ${formatIndoShortDate(range.end)}`, fileTag: `Mingguan_${weekVal}` };
    }
    return { mode, start: "", end: "", label: "Mingguan", fileTag: "Mingguan" };
  }
  if (mode === "bulanan") {
    const monthVal = document.getElementById(`${prefix}AbsenDateMonth`)?.value || "";
    if (/^\d{4}-\d{2}$/.test(monthVal)) {
      const [y, m] = monthVal.split("-").map(Number);
      const lastDay = new Date(y, m, 0).getDate();
      const months = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
      return { mode, start: `${monthVal}-01`, end: `${monthVal}-${String(lastDay).padStart(2, "0")}`, label: `Bulanan: ${months[m - 1] || m} ${y}`, fileTag: `Bulanan_${monthVal}` };
    }
    return { mode, start: "", end: "", label: "Bulanan", fileTag: "Bulanan" };
  }
  if (mode === "kustom") {
    let start = document.getElementById(`${prefix}AbsenDateStart`)?.value || "";
    let end = document.getElementById(`${prefix}AbsenDateEnd`)?.value || "";
    if (start && end && start > end) [start, end] = [end, start];
    let label = "Rentang Tanggal";
    if (start && end) label = `${formatIndoShortDate(start)} – ${formatIndoShortDate(end)}`;
    else if (start) label = `Mulai ${formatIndoShortDate(start)}`;
    else if (end) label = `Sampai ${formatIndoShortDate(end)}`;
    return { mode, start, end, label, fileTag: (start || end) ? `Rentang_${start || "awal"}_sd_${end || "akhir"}` : "Rentang" };
  }
  return { mode: "all", start: "", end: "", label: "Semua Data", fileTag: "Semua" };
}

export function matchesAbsenDateFilter(a, attKey, prefix, resolvedRange = null) {
  const range = resolvedRange || resolveAbsenDateRange(prefix);
  if (range.mode === "all" || (!range.start && !range.end)) return true;
  const iso = getAttendanceIsoDate(a, attKey);
  if (!iso) return false;
  if (range.start && iso < range.start) return false;
  if (range.end && iso > range.end) return false;
  return true;
}

export function updateAbsenPeriodBadge(prefix, count, resolvedRange = null) {
  const infoEl = document.getElementById(`${prefix}AbsenPeriodInfo`);
  if (!infoEl) return;
  const range = resolvedRange || resolveAbsenDateRange(prefix);
  infoEl.textContent = `${range.label} • ${count} data`;
}

// Excel Export & Import
export function createAutoFitSheet(rows) {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = (rows[0] || []).map((_, colIdx) => {
    let maxLen = 12;
    rows.forEach(r => {
      const cellVal = r[colIdx] != null ? String(r[colIdx]) : "";
      if (cellVal.length > maxLen) maxLen = Math.min(cellVal.length + 3, 55);
    });
    return { wch: maxLen };
  });
  return ws;
}

export function downloadWorkbookXLSX(sheetsMap, fileName) {
  if (typeof XLSX === "undefined") {
    showPopupAlert("Pustaka Excel Belum Siap", "Pastikan koneksi internet aktif untuk memuat modul Excel.", "error");
    return;
  }
  const wb = XLSX.utils.book_new();
  for (const [sheetName, rows] of Object.entries(sheetsMap)) {
    XLSX.utils.book_append_sheet(wb, createAutoFitSheet(rows), sheetName.slice(0, 31));
  }
  XLSX.writeFile(wb, fileName);
}

export function downloadTemplateGuruXLSX() {
  downloadWorkbookXLSX({
    "Template_Guru": [
      ["id", "name", "phone", "pin"],
      ["guru_contoh_1", "Budi Santoso, S.Pd.", "081234567890", "1234"],
      ["guru_contoh_2", "Siti Rahmawati, S.Kom.", "081298765432", "1234"]
    ]
  }, "Template_Upload_Guru_PKL.xlsx");
}

export function downloadTemplateDudikaXLSX() {
  downloadWorkbookXLSX({
    "Template_DUDIKA": [
      ["id", "name", "tempat", "pimpinan", "jabatan", "phone", "pin"],
      ["dudika_contoh_1", "Hendra Wijaya", "BENGKEL MOTOR MAJU", "H. Ahmad Fauzi, S.T.", "Kepala Bengkel", "081345678901", "1234"],
      ["dudika_contoh_2", "Rina Kartika", "STUDIO DESAIN KREATIF", "Rina Kartika, S.Ds.", "Direktur", "081398765432", "1234"]
    ]
  }, "Template_Upload_DUDIKA_PKL.xlsx");
}

export async function handleUploadUsersExcel(targetRole, syncCallback) {
  const inputId = targetRole === "guru" ? "fileUploadGuruExcel" : "fileUploadDudikaExcel";
  const fileInput = document.getElementById(inputId);
  const file = fileInput ? fileInput.files[0] : null;
  if (!file) {
    showPopupAlert("File Belum Dipilih", "Silakan pilih file Excel (.xlsx / .xls / .csv) terlebih dahulu.", "error");
    return;
  }

  const reader = new FileReader();
  reader.onload = async function (evt) {
    try {
      const data = new Uint8Array(evt.target.result);
      const workbook = XLSX.read(data, { type: "array" });
      const jsonRows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { defval: "" });
      if (!jsonRows.length) {
        showPopupAlert("File Kosong", "Tidak ada baris data yang ditemukan di dalam file Excel.", "error");
        return;
      }

      const updates = {};
      let count = 0;
      jsonRows.forEach((rawRow, idx) => {
        const row = {};
        for (const [k, v] of Object.entries(rawRow)) row[k.trim().toLowerCase()] = String(v).trim();
        const name = row.name || row.nama || row["nama lengkap"] || "";
        if (!name) return;

        const rawId = row.id || row.username || row.nip || `${targetRole}_${Date.now()}_${idx}`;
        const cleanId = rawId.replace(/[.#$\[\]\/]/g, "_");
        const pin = row.pin || "1234";
        const phone = row.phone || row.hp || row.no_hp || "";

        if (targetRole === "guru") {
          updates[`${targetRole}_${cleanId}`] = { id: cleanId, role: "guru", name, phone, pin };
          count++;
        } else if (targetRole === "dudika") {
          const tempat = row.tempat || row.instansi || row["tempat pkl"] || name.toUpperCase();
          const pimpinan = row.pimpinan || row["nama pimpinan"] || "";
          const jabatan = row.jabatan || "Pembimbing Lapangan";
          updates[`${targetRole}_${cleanId}`] = { id: cleanId, role: "dudika", name, tempat, pimpinan, jabatan, phone, pin };
          count++;
        }
      });

      if (count === 0) {
        showPopupAlert("Format Kolom Tidak Sesuai", "Pastikan file memiliki kolom 'name' (dan 'tempat' untuk DUDIKA).", "error");
        return;
      }

      await dbPatch("users", updates);
      invalidateUsersCache();
      fileInput.value = "";
      showPopupAlert("Upload Excel Berhasil", `Sebanyak ${count} akun ${targetRole.toUpperCase()} berhasil disimpan ke database.`, "success");
      if (syncCallback) await syncCallback(true);
    } catch (err) {
      showPopupAlert("Gagal Membaca Excel", "Pastikan file berformat .xlsx, .xls, atau .csv yang valid.", "error");
    }
  };
  reader.readAsArrayBuffer(file);
}
