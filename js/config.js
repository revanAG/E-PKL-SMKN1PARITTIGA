// =========================================================================
// KONFIGURASI UTAMA & STATE APLIKASI E-PKL SMKN 1 PARITTIGA
// =========================================================================
export const FIREBASE_DB_URL = "https://epkl-smkn1-parittiga-default-rtdb.asia-southeast1.firebasedatabase.app";
export const isFirebaseConfigured = FIREBASE_DB_URL && FIREBASE_DB_URL.startsWith("https://");

export const DAFTAR_KELAS_PKL = [
  "XII TKJ 1", "XII TKJ 2", "XII TKJ 3",
  "XII TSM 1", "XII TSM 2",
  "XII DKV 1", "XII DKV 2",
  "XII TITL"
];

export const SESSION_STORAGE_KEY = "epkl_user_session_v2";
export const USERS_CACHE_KEY = "epkl_users_cache_v2";
export const USERS_CACHE_TTL_MS = 30 * 60 * 1000; // Cache daftar akun 30 menit di browser
export const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

export const PAGE_SIZE = 25;
export const GURU_REKAP_ABSEN_PAGE_SIZE = 10;
export const MAX_GURU_CHANGES = 3;
export const JAM_MASUK_MULAI_MENIT = 6 * 60;   // 06:00 WIB
export const JAM_PULANG_MAKS_MENIT = 21 * 60;  // 21:00 WIB

export const state = {
  currentUser: null,
  dbCache: { users: {}, journals: {}, attendance: {}, grades: {}, presence: {}, reportsMeta: {} },
  selectedUserKeys: new Set(),
  isSyncInProgress: false,
  isFullDataLoaded: false,
  lastPresenceUpdateTs: 0,
  currentAdminTab: "rekap",
  pendingAbsenTipe: "Masuk",
  absenClockTimer: null,
  absenCurrentCoords: null,
  absenCompressedPhotoBase64: "",
  izinSakitPhotoBase64: "",
  manualSusulanPhotoBase64: "",
  jurnalCompressedPhotoBase64: "",
  editJurnalPhotoBase64: "",
  pageState: {
    admin_rekap: 1, admin_absen: 1, admin_jurnal: 1, admin_users: 1,
    siswa_absen: 1, siswa_jurnal: 1,
    guru_siswa: 1, guru_penilaian: 1, guru_absen: 1, guru_absen_rekap: 1, guru_jurnal: 1,
    dudika_siswa: 1, dudika_penilaian: 1, dudika_absen: 1, dudika_jurnal: 1
  },
  searchTimers: {}
};
