/* 01-trang-thai-toan-cuc.js — Hằng số dùng chung + toàn bộ biến trạng thái (state) của app: dữ liệu thẻ/bộ thẻ, tài khoản, lớp học, bài kiểm tra, các cờ mở/đóng modal...
   (Phần 1-159 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

const COLORS = ['#eba53e','#47b9a5','#ef5b73','#9d8ef2','#5aa3e6','#dd94cf'];
const STORE_KEY = 'srs_data_v1';

// ---- Phát hiện iPhone/iPad + đã "Thêm vào màn hình chính" hay chưa ----
// Safari trên iOS KHÔNG hỗ trợ sự kiện beforeinstallprompt (khác Chrome/
// Android), nên không thể tự hiện nút "Cài đặt". Cách duy nhất là người
// dùng tự bấm nút Chia sẻ rồi chọn "Thêm vào MH chính" — 2 hàm dưới dùng để
// biết khi nào cần nhắc việc đó, và (quan trọng hơn) để không mời họ bật
// "Nhắc đúng giờ" (Web Push) khi App chưa cài, vì Push API trên iOS chỉ chạy
// được sau khi đã ở chế độ standalone (đã thêm vào MH chính).
function isIOSDevice(){
  return /iP(hone|od|ad)/.test(navigator.platform) ||
    (navigator.userAgent.includes('Macintosh') && 'ontouchend' in document); // iPad báo là Mac từ iPadOS 13
}
function isStandaloneMode(){
  return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    window.navigator.standalone === true; // navigator.standalone: cờ riêng của Safari/iOS
}
let iosBannerDismissed = false;
try{ iosBannerDismissed = localStorage.getItem('srs_ios_banner_dismissed') === '1'; }catch(e){ /* ignore */ }
function dismissIosBanner(){
  iosBannerDismissed = true;
  try{ localStorage.setItem('srs_ios_banner_dismissed', '1'); }catch(e){ /* ignore */ }
  render();
}

// Best-guess the theme synchronously, before IndexedDB has loaded the real
// settings, so the page doesn't flash the wrong colors on startup.
(function preApplyTheme(){
  try{
    const cached = localStorage.getItem('srs_theme') || 'system';
    const effective = (cached === 'system')
      ? ((window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark')
      : cached;
    if(effective === 'light') document.documentElement.setAttribute('data-theme', 'light');
  }catch(e){ /* ignore */ }
})();

// URL của Cloudflare Worker sau khi deploy (xem mục "Nhắc đúng giờ" trong HUONG-DAN.md)
// — cần thay dòng dưới đây bằng URL thật trước khi tính năng nhắc-đúng-giờ hoạt động
const PUSH_SERVER_URL = 'https://on-tap-push.nguyenngochuy8816.workers.dev';
// URL của Cloudflare Worker phụ trách đăng nhập + đồng bộ dữ liệu qua các máy
// (xem mục "Tài khoản & đồng bộ" trong HUONG-DAN.md) — thay bằng URL thật
// sau khi deploy worker trong thư mục sync-server/
const SYNC_SERVER_URL = 'https://on-tap-sync.nguyenngochuy8816.workers.dev/';
const DEFAULT_SETTINGS = { pushEnabled: false, pushHour: 20, pushMinute: 0, theme: 'system', autoSpeakVocab: true, vocabNewPerDay: 20, vocabBatchSize: 20, vocabReverseMode: 'sometimes', vocabDailyGoal: 30, vocabReviewCap: 150, vocabTimer: 15, vocabTimerEarly: false };
// Streak + XP + huy hiệu — tiến trình học tập lâu dài, tách riêng khỏi từng
// thẻ để không ảnh hưởng thuật toán ôn tập ngắt quãng ở trên.
const DEFAULT_PROGRESS = {
  xp: 0, totalReviews: 0,
  streak: 0, bestStreak: 0, lastStudyDate: null,
  streakFreezes: 1,      // số lượt "đóng băng" chuỗi ngày còn lại (bù 1 ngày lỡ quên ôn)
  badges: [],            // id các huy hiệu đã mở khoá, xem BADGE_DEFS
  reviewLog: {}          // {"YYYY-MM-DD": số lượt chấm điểm trong ngày đó} — dùng cho ô "Đã học hôm nay"
};
let DATA = { cards: [], subjects: [], vocab: [], vocabTopics: [], wordFamilies: [], settings: Object.assign({}, DEFAULT_SETTINGS), progress: Object.assign({}, DEFAULT_PROGRESS), updatedAt: 0 };
let VIEW = 'home';
/* ---- account / cross-device sync state ---- */
let AUTH = { token: null, email: null, role: null, name: null, userId: null }; // loaded from localStorage in loadAuth()
let authMode = 'login';                       // 'login' | 'register'
let authBusy = false;
let authError = '';
let authModalOpen = false;                    // dedicated login/register screen, opened from Settings
let authModalFresh = false;
let registerRole = 'student';                  // 'student' | 'teacher' — chosen on the register form
let syncStatus = 'idle';                      // 'idle' | 'syncing' | 'synced' | 'error'
let pendingSyncChoice = null;                 // {data, updatedAt} — set when both local & remote have data at login
/* ---- classrooms (teacher creates, student joins with a short code) ---- */
let CLASSROOMS = [];                          // teacher: [{id,code,name,members:[{email,joinedAt}]}]  student: [{id,name,teacherEmail}]
let classroomsLoaded = false;
let classroomsLoading = false;
let classroomBusy = false;
let classroomError = '';
let classroomMembersView = null;               // classroom object being viewed in "Học sinh" modal, or null
let classroomConfirm = null;                   // {type:'delete'|'leave', id, name} — drives the confirm modal
let renameModalOpen = false;                    // "Đổi tên hiển thị" modal
let renameBusy = false;
let renameError = '';

/* ---- tests / quizzes (teacher creates, tied to one classroom) ---- */
let testManagerClassroom = null;               // {id, name} of the classroom whose test list is open, or null
let testManagerFresh = false;
let TESTS = [];                                 // [{id,title,questionCount,createdAt,updatedAt}] for the open classroom
let testsLoading = false;
let testBusy = false;
let testError = '';
let newTestType = 'mcq';                        // 'mcq' | 'essay' — loại của bài kiểm tra sắp tạo, chọn trong renderTestManager
let NOTIFICATIONS = [];                         // [{id,type,title,body,classroomId,testId,read,createdAt}]
let notificationsUnreadCount = 0;
let notificationsPanelOpen = false;
let notificationsPanelFresh = false;
let notificationsLoadedOnce = false;

let testEditorOpen = null;                      // {id,title,classroomId,questions:[...]} of the test being edited, or null
let testEditorFresh = false;
let testTitleEditing = false;                   // inline-editing the test title

let questionEditorOpen = null;                  // {mode:'add'|'edit', id?, type, prompt, imageData, data} while the editor is open
let questionEditorFresh = false;
let questionBusy = false;
let questionError = '';
let questionImageProcessing = false;            // resizing/compressing the picked image, before it's attached to the question

let testConfirm = null;                         // {type:'delete-test'|'delete-question', id, label} — drives the confirm modal
let bulkImportOpen = null;                      // {text, busy, error} while the "Dán nhanh nhiều câu" modal is open
let fileImportOpen = null;                      // {status:'busy'|'preview'|'error', ...} while "Nhập đề từ file Word" modal is open
let testAttachmentBusy = false;                 // uploading/removing the PDF/Word đề bài attached to a test
let testAttachmentError = '';
let filePreviewOpen = null;                     // {name, mime, dataUrl, html, loading, error} while the in-app file viewer is open

/* ---- giao bài & xem điểm (giáo viên) ---- */
let publishBusy = false;
let testSubmissionsOpen = null;                 // {testId, title} whose submissions page is open
let TEST_SUBMISSIONS = [];
let testSubmissionsLoading = false;

let submissionDetailOpen = null;                // {testId, title, studentId, studentEmail, studentName, score, total, attemptCount, submittedAt, detail} — 1 học sinh, để giáo viên xem/chấm
let submissionDetailLoading = false;
let essayGradeOpen = null;                      // {questionId, prompt, rubric, submittedImages, status, note, busy, step, tool, color, pages:[{rot,strokes,comment}], imgEls} — màn chấm 1 câu tự luận (từng ảnh một)

/* ---- làm bài kiểm tra (học sinh) ---- */
let studentTestListClassroom = null;            // {id, name} whose test list (student view) is open
let studentTests = [];
let studentTestsLoading = false;
let studentTestError = '';

let studentTestDetailOpen = null;               // {id,title,maxAttempts,questions,mySubmission,resultDetail?} landing page for 1 test
let testReviewOpen = false;                     // true while the dedicated "Xem lại bài làm" page is open

let takeTestOpen = null;                        // {id,title,questions} while actively taking a test
let takeTestAnswers = {};                       // {questionId: answer}
let takeTestDeadline = null;      // epoch ms — mốc hết giờ nếu bài có giới hạn thời gian, null = không giới hạn
let takeTestCountdownHandle = null; // setInterval id của đồng hồ đếm ngược làm bài, dọn dẹp khi nộp/thoát
let takeTestLocked = false;       // true khi đã hết giờ và đang tự động nộp — khoá không cho bấm gì thêm
let essayPhotoProcessing = null;                // questionId whose photo is currently being compressed/added, or null
let reviewQueue = [];
let sessionHadMiss = false;          // có thẻ nào bị chấm "Quên" trong phiên hiện tại không (huy hiệu Phiên hoàn hảo)
let sessionXpEarned = 0;             // XP kiếm được trong phiên hiện tại, hiện ở màn hoàn thành
let sessionCompletionHandled = false;// tránh cộng huy hiệu/toast lặp lại khi renderReview() gọi lại nhiều lần
let reviewIdx = 0;
let flipped = false;
let reviewHistory = [];  // stack of {cardId, snapshot, idx} — powers the undo button
let reviewMenuOpen = false;
let addSubjectChoice = null;
let subjectModalOpen = false;
let subjectModalColor = COLORS[0];
let subjectModalCountdownEnabled = false;  // đang bật/tắt đếm ngược cho bộ thẻ đang tạo/sửa trong modal
let subjectModalCountdownSeconds = 15;     // số giây đếm ngược đang chọn trong modal
let newSubjectParentId = null;   // parent for the subject the modal is about to create
let editSubjectId = null;        // if set, the modal edits (renames/recolors) this subject instead of creating one
// Bộ thẻ nào đang "mở" (hiện các bộ thẻ phụ bên trong) trên Trang chủ — cây
// lồng nhau kiểu AnkiDroid, thay cho cách bấm-vào-để-chuyển-trang cũ.
// Lưu vào localStorage để giữ trạng thái mở/thu gọn giữa các lần mở app.
let expandedSubjects = new Set();
try{
  const _expandedRaw = localStorage.getItem('srs_deck_expanded');
  if(_expandedRaw) JSON.parse(_expandedRaw).forEach(id=>expandedSubjects.add(id));
}catch(e){ /* ignore */ }
function saveExpandedSubjects(){
  try{ localStorage.setItem('srs_deck_expanded', JSON.stringify(Array.from(expandedSubjects))); }catch(e){ /* ignore */ }
}
function toggleSubjectExpanded(id){
  if(expandedSubjects.has(id)) expandedSubjects.delete(id); else expandedSubjects.add(id);
  saveExpandedSubjects();
}
// Tương tự expandedSubjects ở trên nhưng cho cây CHỦ ĐỀ trong tab Từ vựng
// Anh — trước đây các chủ đề (kể cả chủ đề con) bị dồn hết vào 1 hàng chip
// cuộn ngang, với chủ đề mẹ có hàng chục/hàng trăm chủ đề con thì cuộn
// ngang để tìm rất khó. Đổi sang cây thu gọn/mở rộng theo chiều dọc, giống
// hệt cách hiển thị Bộ thẻ, để chỉ hiện các chủ đề con khi mẹ của nó đang
// mở — vừa gọn vừa dễ định vị hơn nhiều so với hàng chục item nằm ngang.
let expandedVocabTopics = new Set();
try{
  const _expandedVtRaw = localStorage.getItem('srs_vocab_topic_expanded');
  if(_expandedVtRaw) JSON.parse(_expandedVtRaw).forEach(id=>expandedVocabTopics.add(id));
}catch(e){ /* ignore */ }
function saveExpandedVocabTopics(){
  try{ localStorage.setItem('srs_vocab_topic_expanded', JSON.stringify(Array.from(expandedVocabTopics))); }catch(e){ /* ignore */ }
}
function toggleVocabTopicExpanded(id){
  if(expandedVocabTopics.has(id)) expandedVocabTopics.delete(id); else expandedVocabTopics.add(id);
  saveExpandedVocabTopics();
}
let actionSheetItems = null;     // array of {icon,label,onClick,danger} — drives the bottom action sheet
let manageFilterSubjectId = null; // if set, "Thẻ ghi nhớ" tab only shows cards from this subject's subtree
let deleteSubjectId = null;
let deleteCardId = null;
let editCardId = null; // id của thẻ đang mở modal "Sửa thẻ" (null = đang đóng)
let manageSearch = '';
let sessionSubjectFilter = null;
let timeModalOpen = false;
let themeModalOpen = false;
let settingsPanelOpen = false;
let settingsPanelFresh = false;
let timeModalHour = 20;
let timeModalMinute = 0;
const TIME_ITEM_H = 44;

/* ---- chế độ trả lời khi ôn tập: lật thẻ / gõ đáp án / trắc nghiệm nhanh ---- */
let reviewInputMode = 'flip';    // 'flip' | 'type' | 'write' | 'quiz' — nhớ lại lựa chọn lần ôn trước
try{ reviewInputMode = localStorage.getItem('srs_review_mode') || 'flip'; }catch(e){ /* ignore */ }
function setReviewInputMode(mode){
  reviewInputMode = mode;
  try{ localStorage.setItem('srs_review_mode', mode); }catch(e){ /* ignore */ }
}
let typedAnswerValue = '';       // đang gõ gì ở chế độ "Gõ đáp án", cho đúng thẻ hiện tại
let typedAnswerChecked = false;  // đã bấm "Kiểm tra" cho thẻ hiện tại chưa
let typedAnswerCorrect = false;
let writtenAnswerValue = '';     // đang viết gì ở chế độ "Viết đáp án" (khung nhiều dòng), cho đúng thẻ hiện tại
let writtenAnswerChecked = false;// đã bấm "Kiểm tra" cho thẻ hiện tại chưa
let writtenAnswerCorrect = false;
let quizCurrentCardId = null;    // id thẻ mà quizCurrentChoices đang ứng với — tránh sinh lại đáp án mỗi lần vẽ lại
let quizCurrentChoices = [];     // các lựa chọn trắc nghiệm (đã xáo trộn) cho thẻ hiện tại
let quizSelectedChoice = null;
let quizIsCorrect = false;
let quizCountdownRemaining = null;  // số giây còn lại — null khi không bật đếm ngược cho thẻ hiện tại
let quizCountdownHandle = null;     // setInterval id, dọn dẹp khi chuyển thẻ/đổi chế độ/rời màn ôn tập
let quizCountdownCardId = null;     // id thẻ mà bộ đếm đang chạy ứng với — tránh khởi động lại mỗi lần vẽ

/* ---- soạn thẻ: loại "Lật thẻ" (mặc định) hay "Điền từ" (cloze) ---- */
let addCardType = 'basic';       // 'basic' | 'cloze' — chọn ở màn Thêm thẻ

/* ---- bản nháp thẻ đang soạn dở (màn Thêm thẻ) ----
   Vì sao cần: các ô nhập ở màn Thêm thẻ (front/back/cloze) là <textarea>
   "thường" — chữ gõ vào chỉ nằm trong chính cái DOM node đó, KHÔNG được lưu
   vào biến state nào cả. Mà render() thì luôn xoá sạch $app.innerHTML rồi
   vẽ lại từ đầu (xem hàm render()) — bất cứ thứ gì gọi render() trong lúc
   đang gõ dở (tải thông báo mỗi 60s, mở lại app sau khi rời sang ứng dụng
   khác, bản cập nhật app mới cài xong...) đều xoá bay toàn bộ chữ đang gõ
   vì textarea bị tạo lại từ con số 0. Đây chính là nguyên nhân gây ra lỗi
   "gõ được một lúc là mất hết chữ".
   Cách sửa: mọi lần gõ đều đồng bộ ngay vào addCardDraft (và ghi nhẹ xuống
   localStorage), rồi mỗi lần vẽ lại màn Thêm thẻ đều lấy chữ từ đây ra điền
   lại vào textarea — kể cả khi app phải khởi động lại hẳn (ví dụ do cập
   nhật service worker) thì mở app lên vẫn thấy đúng chữ đang soạn dở. */
let addCardDraft = { front:'', back:'', cloze:'', type:null, subjectId:null };
try{
  const _rawAddDraft = localStorage.getItem('srs_add_draft');
  if(_rawAddDraft) addCardDraft = Object.assign(addCardDraft, JSON.parse(_rawAddDraft));
}catch(e){ /* ignore */ }
function addCardDraftHasContent(){
  return !!((addCardDraft.front||'').trim() || (addCardDraft.back||'').trim() || (addCardDraft.cloze||'').trim());
}
let _addCardDraftSaveDebounce = null;
function saveAddCardDraft(){
  clearTimeout(_addCardDraftSaveDebounce);
  _addCardDraftSaveDebounce = setTimeout(()=>{
    try{
      if(addCardDraftHasContent()) localStorage.setItem('srs_add_draft', JSON.stringify(addCardDraft));
      else localStorage.removeItem('srs_add_draft');
    }catch(e){ /* ignore */ }
  }, 250);
}
function clearAddCardDraft(){
  addCardDraft = { front:'', back:'', cloze:'', type:null, subjectId:null };
  clearTimeout(_addCardDraftSaveDebounce);
  try{ localStorage.removeItem('srs_add_draft'); }catch(e){ /* ignore */ }
}

/* ---- trò chơi Ghép thẻ — chỉ để luyện vui, không ảnh hưởng lịch ôn tập ---- */
let matchGameSubjectId = null;
let matchGamePairs = [];         // [{cardId, front, back}] các cặp trong ván đang chơi
let matchGameLeftOrder = [];     // thứ tự cardId ở cột trái (đã xáo trộn riêng)
let matchGameRightOrder = [];    // thứ tự cardId ở cột phải (đã xáo trộn riêng)
let matchGameMatchedIds = new Set();
let matchGameSelectedLeft = null;
let matchGameSelectedRight = null;
let matchGameWrongFlash = null;  // {left,right} — vừa chọn sai 1 cặp, đang chớp đỏ trước khi tự bỏ chọn
let matchGameMistakes = 0;
let matchGameStartedAt = 0;
let matchGameFinishedAt = null;
let matchGameTimerHandle = null; // id của setInterval đồng hồ, dọn dẹp khi rời màn chơi

const $app = document.getElementById('app');

// Long-pressing cards/buttons shouldn't trigger the OS text-selection
// handles or the "Search Google for..." context menu — only real text
// fields (typing a card's front/back, etc.) should still get that.
document.addEventListener('contextmenu', (e)=>{
  const tag = e.target.tagName;
  if(tag !== 'INPUT' && tag !== 'TEXTAREA') e.preventDefault();
});

/* 02-du-lieu-luu-tru.js — Hàm tiện ích nhỏ (uid, định dạng ngày giờ) + lưu/đọc dữ liệu bằng IndexedDB + các hàm truy vấn bộ thẻ (subjectById, childSubjects, dueCards...)
   (Phần 160-278 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

function uid(){ return Math.random().toString(36).slice(2,10) + Date.now().toString(36); }
function dayMs(n){ return n * 86400000; }
function fmtInterval(days){
  if(days < 1){ const m = Math.round(days*1440); return m < 60 ? m+'p' : Math.round(m/60)+'g'; }
  if(days < 30) return Math.round(days)+'n';
  if(days < 365) return Math.round(days/30)+'th';
  return (days/365).toFixed(1)+'nă';
}
function todayLabel(){
  const d = new Date();
  const days=['CN','Th 2','Th 3','Th 4','Th 5','Th 6','Th 7'];
  return days[d.getDay()] + ', ' + d.getDate() + '/' + (d.getMonth()+1);
}

/* ---- IndexedDB storage layer (unlimited local storage, fully offline) ---- */
const DB_NAME = 'srs_app_db';
const DB_STORE = 'kv';
let _dbPromise = null;
function openDB(){
  if(_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve, reject)=>{
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = ()=>{ req.result.createObjectStore(DB_STORE); };
    req.onsuccess = ()=> resolve(req.result);
    req.onerror = ()=> reject(req.error);
  });
  return _dbPromise;
}
async function idbGet(key){
  const db = await openDB();
  return new Promise((resolve, reject)=>{
    const tx = db.transaction(DB_STORE, 'readonly');
    const r = tx.objectStore(DB_STORE).get(key);
    r.onsuccess = ()=> resolve(r.result);
    r.onerror = ()=> reject(r.error);
  });
}
async function idbSet(key, value){
  const db = await openDB();
  return new Promise((resolve, reject)=>{
    const tx = db.transaction(DB_STORE, 'readwrite');
    tx.objectStore(DB_STORE).put(value, key);
    tx.oncomplete = ()=> resolve(true);
    tx.onerror = ()=> reject(tx.error);
  });
}

async function loadData(){
  try{
    const val = await idbGet(STORE_KEY);
    if(val){
      DATA = JSON.parse(val);
      DATA.settings = Object.assign({}, DEFAULT_SETTINGS, DATA.settings || {});
      DATA.updatedAt = DATA.updatedAt || 0;
      normalizeSubjects();
      normalizeProgress();
      normalizeVocab();
      snapshotAll();
      return;
    }
  }catch(e){ console.error('load failed', e); }
  // start empty — no seed subjects or cards
  DATA = {
    settings: Object.assign({}, DEFAULT_SETTINGS),
    progress: Object.assign({}, DEFAULT_PROGRESS),
    subjects: [],
    cards: [],
    vocab: [],
    vocabTopics: [],
    wordFamilies: [],
    updatedAt: 0
  };
  snapshotAll();
  await saveData();
}

// Lưu "chậm 1 nhịp" cho những thao tác dồn dập (chấm điểm từng thẻ lúc ôn tập):
// mỗi lần bấm chỉ đánh dấu, gom lại ~0.6 giây sau mới ghi 1 lần — thay vì mỗi
// cái bấm lại stringify + ghi cả kho dữ liệu lớn. Có chốt chặn: ghi ngay khi
// ẩn app/đóng tab, và saveData() thường luôn ghi tức thì (kèm huỷ lượt chờ).
let _saveSoonTimer = null, _saveSoonDirty = false;
function saveDataSoon(){
  markSyncDirty();
  DATA.updatedAt = Date.now();
  _saveSoonDirty = true;
  clearTimeout(_saveSoonTimer);
  _saveSoonTimer = setTimeout(flushSaveSoon, 600);
  schedulePush();
}
async function flushSaveSoon(){
  clearTimeout(_saveSoonTimer);
  if(!_saveSoonDirty) return;
  _saveSoonDirty = false;
  trackChanges();
  try{ await idbSet(STORE_KEY, JSON.stringify(DATA)); }
  catch(e){ console.error('save failed', e); toast('Lỗi lưu dữ liệu'); }
}
window.addEventListener('pagehide', ()=>{ flushSaveSoon(); });
document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState==='hidden') flushSaveSoon(); });

async function saveData(){
  clearTimeout(_saveSoonTimer); _saveSoonDirty = false; // lần ghi này đã bao gồm mọi thay đổi đang chờ
  markSyncDirty();
  trackChanges();
  DATA.updatedAt = Date.now();
  try{ await idbSet(STORE_KEY, JSON.stringify(DATA)); }
  catch(e){ console.error('save failed', e); toast('Lỗi lưu dữ liệu'); }
  schedulePush(); // no-op if not logged in / server not set up
}

function subjectById(id){ return DATA.subjects.find(s=>s.id===id); }
function childSubjects(parentId){
  return DATA.subjects.filter(s => (s.parentId||null) === (parentId||null));
}
function subtreeIds(id){
  const ids = [id];
  childSubjects(id).forEach(c => ids.push(...subtreeIds(c.id)));
  return ids;
}
function subtreeCardCount(id){
  const set = new Set(subtreeIds(id));
  return DATA.cards.filter(c=>set.has(c.subjectId)).length;
}
function dueCards(subjectId){
  const now = Date.now();
  if(!subjectId) return DATA.cards.filter(c => c.due <= now);
  const set = new Set(subtreeIds(subjectId));
  return DATA.cards.filter(c => c.due <= now && set.has(c.subjectId));
}
// Số lượt thẻ đã chấm điểm (Quên/Khó/Nhớ/Dễ) trong ngày hôm nay — dùng cho
// ô thống kê "Đã học hôm nay". Đếm theo lượt chấm, không phải theo thẻ, nên
// 1 thẻ ôn lại nhiều lần trong ngày (ví dụ bấm "Quên" rồi gặp lại) vẫn được
// tính đủ mỗi lần.
function reviewsToday(){
  normalizeProgress();
  return DATA.progress.reviewLog[todayKey()] || 0;
}
// Dự báo số thẻ đến hạn ôn mỗi ngày trong `days` ngày tới (mặc định 30).
// Ngày đầu tiên (hôm nay) gộp cả thẻ đã quá hạn từ trước, để khớp với số ở
// ô "Đến hạn hôm nay"; các ngày sau chỉ tính thẻ rơi đúng vào ngày đó.
// Dự báo TỪ VỰNG: chỉ tính từ đã học (từ chưa học không có lịch ôn). Hôm nay = mọi từ đã học
// có hạn trong hôm nay (kể cả quá hạn), đúng bằng số "đến hạn hôm nay" ở màn Từ vựng và màn Giảm tải.
function forecastVocabByDay(days, items){
  const words = (items || DATA.vocab).filter(vocabSeen);
  const startMs = startOfTodayMs(), endToday = startMs + 86400000;
  const counts = new Array(days).fill(0);
  words.forEach(w=>{
    const idx = w.due < endToday ? 0 : Math.floor((w.due - startMs) / 86400000);
    if(idx >= 0 && idx < days) counts[idx]++;
  });
  return counts.map((count, i)=>({ date: new Date(startMs + i * 86400000), count }));
}
function forecastDueByDay(days, subjectId, items){
  days = days || 30;
  const cards = items || (subjectId ? subjectCards(subjectId) : DATA.cards);
  const startOfToday = new Date();
  startOfToday.setHours(0,0,0,0);
  const startMs = startOfToday.getTime();
  const buckets = [];
  for(let i=0;i<days;i++){
    const dayStart = startMs + i*86400000;
    const dayEnd = dayStart + 86400000;
    const count = i===0
      ? cards.filter(c => c.due < dayEnd).length
      : cards.filter(c => c.due >= dayStart && c.due < dayEnd).length;
    buckets.push({ date: new Date(dayStart), count });
  }
  return buckets;
}
// Toàn bộ thẻ trong 1 bộ + các bộ thẻ phụ bên trong nó, KHÔNG lọc theo hạn ôn
// — dùng cho trò chơi Ghép thẻ (luyện tự do, không theo lịch ôn tập).
function subjectCards(subjectId){
  if(!subjectId) return DATA.cards.slice();
  const set = new Set(subtreeIds(subjectId));
  return DATA.cards.filter(c => set.has(c.subjectId));
}
function deleteSubjectCascade(id){
  const set = new Set(subtreeIds(id));
  DATA.subjects = DATA.subjects.filter(s=>!set.has(s.id));
  DATA.cards = DATA.cards.filter(c=>!set.has(c.subjectId));
}
function subjectPath(id){
  const path = [];
  let cur = subjectById(id);
  while(cur){ path.unshift(cur); cur = cur.parentId ? subjectById(cur.parentId) : null; }
  return path;
}
// Make sure every subject has a parentId (null = top level) — handles data
// saved before nested subjects existed, whether loaded locally or synced.
function normalizeSubjects(){
  DATA.subjects.forEach(s=>{
    if(s.parentId===undefined) s.parentId = null;
    if(s.countdownEnabled===undefined) s.countdownEnabled = false;
    if(!s.countdownSeconds) s.countdownSeconds = 15;
  });
}
// Same idea for progress — fills in the field with sane defaults for data
// saved before the streak/XP/huy hiệu feature existed.
function normalizeProgress(){
  DATA.progress = Object.assign({}, DEFAULT_PROGRESS, DATA.progress || {});
  if(!Array.isArray(DATA.progress.badges)) DATA.progress.badges = [];
  if(!DATA.progress.reviewLog || typeof DATA.progress.reviewLog !== 'object') DATA.progress.reviewLog = {};
  if(!DATA.progress.vocabLog || typeof DATA.progress.vocabLog !== 'object') DATA.progress.vocabLog = {};
  if(!DATA.progress.vocabGoalHit || typeof DATA.progress.vocabGoalHit !== 'object') DATA.progress.vocabGoalHit = {};
  if(typeof DATA.progress.bossWins !== 'number') DATA.progress.bossWins = 0;
  if(typeof DATA.progress.monstersSlain !== 'number') DATA.progress.monstersSlain = 0;
}

// MỤC TIÊU HẰNG NGÀY (từ vựng): số TỪ khác nhau đã ôn trong ngày (một từ bấm Quên
// rồi ôn lại vẫn chỉ tính 1). Ngày nào đạt mục tiêu thì được đánh dấu để tính
// chuỗi ngày liên tiếp. 0 = tắt.
function startOfTodayMs(){ const d = new Date(); d.setHours(0,0,0,0); return d.getTime(); }
function startOfTomorrowMs(){ const d = new Date(); d.setHours(0,0,0,0); d.setDate(d.getDate() + 1); return d.getTime(); }
// Hạn ôn theo NGÀY: từ có khoảng ôn từ 1 ngày trở lên đến hạn từ 00:00 của ngày đến hạn
// (không đợi tròn 24 giờ kể từ lúc ôn). Từ ở bậc phút (5p, 10p, 1 giờ…) vẫn đúng giờ.
function vocabDayDue(now, intervalDays){
  const d = new Date(now);
  d.setHours(0,0,0,0);
  d.setDate(d.getDate() + Math.max(1, Math.round(intervalDays)));
  return d.getTime();
}
function vocabIsDue(w, now){
  if(w.due <= now) return true;
  if(typeof w.learnStep === 'number') return false;   // đang ở bậc phút: đúng giờ
  if(!vocabSeen(w)) return false;
  if((w.interval || 0) < 1) return false;             // khoảng ôn ngắn hơn 1 ngày: đúng giờ
  return w.due < startOfTomorrowMs();                  // khoảng ôn ≥ 1 ngày: đến hạn từ 00:00 ngày đó
}
function vocabGoal(){
  const n = Number(DATA.settings && DATA.settings.vocabDailyGoal);
  return Number.isFinite(n) && n >= 0 ? n : 30;
}
function vocabReviewedToday(){
  const t = startOfTodayMs();
  let n = 0;
  for(const w of DATA.vocab){ if(w.lastReview !== undefined && w.lastReview >= t) n++; }
  return n;
}
function markVocabGoalHit(){
  normalizeProgress();
  const hit = DATA.progress.vocabGoalHit;
  const k = todayKey();
  if(hit[k]) return false;
  hit[k] = true;
  const keys = Object.keys(hit);
  if(keys.length > 120) keys.sort().slice(0, keys.length-120).forEach(d=>delete hit[d]);
  return true;
}
function vocabGoalStreak(){
  const hit = (DATA.progress && DATA.progress.vocabGoalHit) || {};
  const d = new Date();
  if(!hit[dateKey(d)]) d.setDate(d.getDate()-1); // hôm nay chưa đạt thì chuỗi vẫn giữ nếu hôm qua đạt
  let streak = 0;
  while(hit[dateKey(d)] && streak < 400){ streak++; d.setDate(d.getDate()-1); }
  return streak;
}

// Nhật ký ôn TỪ VỰNG theo ngày cho màn Thống kê từ vựng: n = số lượt chấm,
// ok = số lượt nhớ (Nhớ/Dễ), fresh = số từ lần đầu được học. Giữ 120 ngày gần nhất.
function recordVocabLog(quality, isFirst){
  normalizeProgress();
  const log = DATA.progress.vocabLog;
  const k = todayKey();
  const e = log[k] || (log[k] = { n:0, ok:0, fresh:0 });
  e.n += 1;
  if(quality >= 2) e.ok += 1;
  if(isFirst) e.fresh += 1;
  const keys = Object.keys(log);
  if(keys.length > 120) keys.sort().slice(0, keys.length-120).forEach(d=>delete log[d]);
}

// Xoá bớt các ngày quá cũ trong reviewLog (chỉ ô "Đã học hôm nay" cần dữ
// liệu gần đây) để tránh dữ liệu phình to dần theo thời gian dùng app.
function pruneReviewLog(){
  const log = DATA.progress.reviewLog;
  const keys = Object.keys(log);
  if(keys.length <= 60) return;
  keys.sort().slice(0, keys.length-60).forEach(k=>delete log[k]);
}

/* 03-thuat-toan-on-tap.js — Thuật toán ôn tập ngắt quãng (grade), tính XP/cấp độ, chuỗi ngày streak, huy hiệu, và hàm toast() hiện thông báo nhỏ ở góc màn hình
   (Phần 279-424 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

// TỪ CỨNG ĐẦU: từ bị bấm "Quên" ở LEECH_THRESHOLD phiên khác nhau (mỗi phiên tính
// tối đa 1 lần) sẽ được gắn dấu 🩹, đưa vào bộ học riêng, ôn dày hơn (khoảng cách
// tối đa LEECH_MAX_INTERVAL ngày) và có chỗ ghi mẹo nhớ riêng. Nhớ liên tiếp
// LEECH_RECOVER_STREAK lần (Nhớ/Dễ) thì tự ra khỏi bộ.
const LEECH_THRESHOLD = 4;
const LEECH_MAX_INTERVAL = 3;
const LEECH_RECOVER_STREAK = 5;

function grade(card, quality){
  // quality: 0 again, 1 hard, 2 good, 3 easy
  let {ease, interval, reps} = card;
  if(quality===0){
    reps = 0;
    // Không còn độ trễ 10 phút nữa — thẻ "Quên" đến hạn NGAY, để nếu người
    // dùng thoát phiên ôn trước khi kịp gặp lại thẻ này (do quay vòng
    // trong phiên), nó vẫn hiện đúng trong tổng số thẻ đến hạn ở trang chủ.
    interval = 0;
    ease = Math.max(1.3, ease-0.2);
  } else {
    if(reps===0){
      interval = quality===3 ? 2 : 1;
    } else if(reps===1){
      interval = quality===1 ? 3 : quality===2 ? 6 : 8;
    } else {
      const factor = quality===1 ? 1.2 : quality===2 ? ease : ease*1.3;
      interval = Math.round(interval*factor*10)/10;
    }
    reps += 1;
    if(quality===1) ease = Math.max(1.3, ease-0.15);
    if(quality===3) ease = ease+0.15;
  }
  card.ease = ease;
  card.interval = interval;
  card.reps = reps;
  if(card.leech && quality>0 && card.interval > LEECH_MAX_INTERVAL) card.interval = LEECH_MAX_INTERVAL;
  card.due = Date.now() + dayMs(card.interval);
  card.lastReview = Date.now();
}

// LỊCH ÔN TỪ VỰNG kiểu "bậc thang phút": từ mới / từ vừa quên đi qua các bậc
// ngắn trong ngày rồi mới "tốt nghiệp" sang lịch theo ngày, thay vì nhảy thẳng
// lên 1 ngày. Mỗi lần bấm: Quên → về bậc đầu (1 phút, hiện nhãn "<10p");
// Khó = lên 1 bậc, Nhớ = lên 2 bậc, Dễ = lên 3 bậc. Từ mới: Khó 5p · Nhớ 10p · Dễ 20p.
// Qua hết bậc cuối thì sang lịch ngày (1 → 3/6/8 → nhân dần theo ease như cũ).
// (Bộ thẻ các môn khác vẫn dùng grade() cũ.)
const VOCAB_LEARN_STEPS_MIN = [1, 5, 10, 20, 60, 180, 480];
function gradeVocab(card, quality){
  // quality: 0 quên, 1 khó, 2 nhớ, 3 dễ
  const now = Date.now();
  let ease = card.ease || 2.5;
  const inLearning = (typeof card.learnStep === 'number' && card.learnStep >= 0) || !((card.reps||0) > 0);
  if(inLearning){
    const r = (typeof card.learnStep === 'number' && card.learnStep >= 0) ? card.learnStep : 0;
    const next = quality === 0 ? 0 : r + quality;
    if(next >= VOCAB_LEARN_STEPS_MIN.length){
      // Tốt nghiệp: từ vừa quên lúc đang ở lịch dài thì quay lại ~30% khoảng cũ, không về 1 ngày.
      const wasRelearn = card.relearnInterval > 0;
      card.interval = wasRelearn ? card.relearnInterval : (quality === 3 ? 2 : 1);
      card.reps = wasRelearn ? 2 : 1; // từ cũ quên rồi học lại: lần sau nhân tiếp từ khoảng đã giữ, không tụt về 3/6 ngày
      delete card.learnStep;
      delete card.relearnInterval;
      card.due = vocabDayDue(now, card.interval);
    } else {
      card.learnStep = next;
      card.reps = 0;
      card.interval = VOCAB_LEARN_STEPS_MIN[next] / 1440;
      card.due = now + VOCAB_LEARN_STEPS_MIN[next] * 60000;
    }
  } else {
    let { interval, reps } = card;
    if(quality === 0){
      card.relearnInterval = Math.max(1, Math.round(interval * 0.3));
      card.learnStep = 0;
      card.reps = 0;
      card.interval = VOCAB_LEARN_STEPS_MIN[0] / 1440;
      ease = Math.max(1.3, ease - 0.2);
      card.due = now + VOCAB_LEARN_STEPS_MIN[0] * 60000;
    } else {
      if(reps === 1){
        interval = quality === 1 ? 3 : quality === 2 ? 6 : 8;
      } else {
        const factor = quality === 1 ? 1.2 : quality === 2 ? ease : ease * 1.3;
        interval = Math.round(interval * factor * 10) / 10;
      }
      reps += 1;
      if(quality === 1) ease = Math.max(1.3, ease - 0.15);
      if(quality === 3) ease = ease + 0.15;
      if(card.leech && interval > LEECH_MAX_INTERVAL) interval = LEECH_MAX_INTERVAL;
      card.interval = interval;
      card.reps = reps;
      card.due = vocabDayDue(now, interval);
    }
  }
  card.ease = ease;
  card.lastReview = now;
}

/* ---------------- STREAK + XP + HUY HIỆU ---------------- */
// XP mỗi thẻ tuỳ theo mức nhớ chọn — "Quên" vẫn được tính (khuyến khích cứ
// ôn đều, không phạt nặng), nhớ càng chắc thì XP càng cao.
const XP_PER_GRADE = [1, 2, 3, 4]; // [Quên, Khó, Nhớ, Dễ]

// Level tăng dần độ khó: mức 1→2 cần 50 XP, mỗi mức sau cần thêm 20 XP so
// với mức trước — vừa đủ chậm lại để cảm giác "lên cấp" luôn có ý nghĩa.
function levelGap(level){ return 50 + (level-1)*20; }
function computeLevel(xp){
  let level = 1, threshold = 0, gap = levelGap(1);
  while(xp >= threshold + gap){
    threshold += gap;
    level += 1;
    gap = levelGap(level);
  }
  return { level, xpIntoLevel: xp - threshold, xpForThisLevel: gap };
}

function pad2(n){ return String(n).padStart(2,'0'); }
function dateKey(d){ return `${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())}`; }
function todayKey(){ return dateKey(new Date()); }
function weekdayLabelVi(d){ return ['CN','T2','T3','T4','T5','T6','T7'][d.getDay()]; }
// Số ngày lịch chênh lệch giữa 2 khoá "YYYY-MM-DD" (so theo ngày, không theo giờ).
function daysBetweenKeys(a, b){
  const [ay,am,ad] = a.split('-').map(Number);
  const [by,bm,bd] = b.split('-').map(Number);
  const ta = Date.UTC(ay,am-1,ad), tb = Date.UTC(by,bm-1,bd);
  return Math.round((tb-ta) / 86400000);
}

const BADGE_DEFS = {
  first_review:  { icon:'🌱', title:'Buổi ôn đầu tiên', desc:'Ôn tập thẻ đầu tiên của bạn' },
  streak_3:      { icon:'🔥', title:'Chuỗi 3 ngày',      desc:'Ôn tập 3 ngày liên tục' },
  streak_7:      { icon:'🔥', title:'Chuỗi 7 ngày',      desc:'Ôn tập 7 ngày liên tục' },
  streak_30:     { icon:'🏆', title:'Chuỗi 30 ngày',     desc:'Ôn tập 30 ngày liên tục' },
  reviews_100:   { icon:'📚', title:'100 thẻ',           desc:'Ôn tổng cộng 100 lượt thẻ' },
  reviews_500:   { icon:'🎓', title:'500 thẻ',           desc:'Ôn tổng cộng 500 lượt thẻ' },
  reviews_1000:  { icon:'👑', title:'1000 thẻ',          desc:'Ôn tổng cộng 1000 lượt thẻ' },
  level_5:       { icon:'⭐', title:'Cấp độ 5',          desc:'Đạt tới cấp độ 5' },
  level_10:      { icon:'🌟', title:'Cấp độ 10',         desc:'Đạt tới cấp độ 10' },
  perfect_session:{ icon:'✨', title:'Phiên hoàn hảo',   desc:'Ôn hết 1 phiên (≥5 thẻ) không "Quên" câu nào' }
};

function unlockBadge(id){
  if(!DATA.progress.badges.includes(id)){
    DATA.progress.badges.push(id);
    const def = BADGE_DEFS[id];
    if(def) toast(`🏅 Mở khoá huy hiệu: ${def.title}`);
  }
}

function evaluateThresholdBadges(){
  const p = DATA.progress;
  if(p.totalReviews>=1) unlockBadge('first_review');
  if(p.bestStreak>=3) unlockBadge('streak_3');
  if(p.bestStreak>=7) unlockBadge('streak_7');
  if(p.bestStreak>=30) unlockBadge('streak_30');
  if(p.totalReviews>=100) unlockBadge('reviews_100');
  if(p.totalReviews>=500) unlockBadge('reviews_500');
  if(p.totalReviews>=1000) unlockBadge('reviews_1000');
  const lvl = computeLevel(p.xp).level;
  if(lvl>=5) unlockBadge('level_5');
  if(lvl>=10) unlockBadge('level_10');
}

// Cập nhật chuỗi ngày ôn tập — gọi mỗi khi có ít nhất 1 thẻ được chấm điểm.
// An toàn khi gọi nhiều lần trong cùng 1 ngày (không cộng streak trùng).
function recordStudyDay(){
  const p = DATA.progress;
  const today = todayKey();
  if(p.lastStudyDate === today) return; // đã tính hôm nay rồi

  if(!p.lastStudyDate){
    p.streak = 1;
  } else {
    const gap = daysBetweenKeys(p.lastStudyDate, today);
    if(gap === 1){
      p.streak += 1;
    } else if(gap === 2 && p.streakFreezes > 0){
      // Lỡ quên đúng 1 ngày — dùng 1 lượt "đóng băng" để nối chuỗi thay vì mất trắng.
      p.streakFreezes -= 1;
      p.streak += 1;
      toast('❄️ Đã dùng 1 lượt đóng băng để giữ chuỗi ngày!');
    } else {
      p.streak = 1;
    }
  }
  p.lastStudyDate = today;
  p.bestStreak = Math.max(p.bestStreak, p.streak);
  // Thưởng thêm 1 lượt đóng băng mỗi mốc 7 ngày liên tục, tối đa giữ 3 lượt.
  if(p.streak > 0 && p.streak % 7 === 0 && p.streakFreezes < 3){
    p.streakFreezes += 1;
    toast('❄️ Nhận thêm 1 lượt đóng băng chuỗi ngày!');
  }
}

// Gọi ngay sau grade(card, quality) mỗi lần học sinh chấm 1 thẻ.
function recordXpAndStreak(quality){
  normalizeProgress();
  const p = DATA.progress;
  const beforeLevel = computeLevel(p.xp).level;
  p.xp += XP_PER_GRADE[quality] || 0;
  p.totalReviews += 1;
  const tKey = todayKey();
  p.reviewLog[tKey] = (p.reviewLog[tKey] || 0) + 1;
  pruneReviewLog();
  if(quality === 0) sessionHadMiss = true;
  sessionXpEarned += XP_PER_GRADE[quality] || 0;
  recordStudyDay();
  evaluateThresholdBadges();
  const afterLevel = computeLevel(p.xp).level;
  if(afterLevel > beforeLevel) toast(`🎉 Lên cấp ${afterLevel}!`);
}

function toast(msg){
  const t = document.createElement('div');
  t.className='toast';
  t.textContent = msg;
  document.body.appendChild(t);
  requestAnimationFrame(()=>t.classList.add('show'));
  setTimeout(()=>{ t.classList.remove('show'); setTimeout(()=>t.remove(),300); }, 1600);
}

/* 04-khung-giao-dien.js — Khung giao diện dùng chung: bottom sheet (menu bấm giữ), hàm render() điều phối vẽ từng tab, thanh tab dưới, thanh streak/cấp độ đầu Trang chủ
   (Phần 425-622 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

/* ---------------- ACTION SHEET (bottom slide-up menu) ---------------- */
function renderActionSheet(){
  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop';
  backdrop.onclick = (e)=>{ if(e.target===backdrop){ actionSheetItems=null; render(); } };

  const sheet = document.createElement('div');
  sheet.className = 'action-sheet';
  actionSheetItems.forEach(item=>{
    const btn = document.createElement('button');
    btn.className = 'sheet-item' + (item.danger ? ' danger' : '');
    btn.innerHTML = `<span class="sheet-icon">${item.icon||''}</span><span>${escapeHtml(item.label)}</span>`;
    btn.onclick = ()=>{ actionSheetItems=null; item.onClick(); };
    sheet.appendChild(btn);
  });
  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'sheet-item sheet-cancel';
  cancelBtn.textContent = 'Huỷ';
  cancelBtn.onclick = ()=>{ actionSheetItems=null; render(); };
  sheet.appendChild(cancelBtn);

  backdrop.appendChild(sheet);
  requestAnimationFrame(()=> sheet.classList.add('show'));
  return backdrop;
}

// Long-press menu for a specific deck (subject) row.
function openDeckActionSheet(s){
  actionSheetItems = [
    { icon:'➕', label:'Thêm', onClick: ()=>{ addSubjectChoice = s.id; setView('add'); } },
    { icon:'📄', label:'Xem tất cả thẻ', onClick: ()=>{ manageFilterSubjectId = s.id; setView('manage'); } },
    { icon:'🧩', label:'Trò chơi ghép thẻ', onClick: ()=> startMatchGame(s.id) },
    { icon:'🧠', label:'Trắc nghiệm nhanh', onClick: ()=>{
        setReviewInputMode('quiz');
        sessionSubjectFilter = s.id;
        startReview();
      } },
    { icon:'✏️', label:'Đổi tên bộ thẻ', onClick: ()=>{
        editSubjectId = s.id; newSubjectParentId = s.parentId||null; subjectModalColor = s.color;
        subjectModalCountdownEnabled = !!s.countdownEnabled;
        subjectModalCountdownSeconds = s.countdownSeconds || 15;
        subjectModalOpen = true; render();
      } },
    { icon:'📁', label:'Tạo bộ thẻ phụ', onClick: ()=>{
        editSubjectId = null; newSubjectParentId = s.id; subjectModalColor = COLORS[DATA.subjects.length % COLORS.length];
        subjectModalCountdownEnabled = false;
        subjectModalCountdownSeconds = 15;
        subjectModalOpen = true; render();
      } },
    { icon:'🗑', label:'Xoá bộ thẻ', danger:true, onClick: ()=>{ deleteSubjectId = s.id; render(); } },
  ];
  render();
}

// Attaches press-and-hold detection to a deck row without hijacking the
// normal tap (which drills into the deck).
function attachDeckLongPress(row, subject){
  let timer = null, fired = false;
  row.addEventListener('pointerdown', ()=>{
    fired = false;
    timer = setTimeout(()=>{
      fired = true;
      if(navigator.vibrate) navigator.vibrate(12);
      openDeckActionSheet(subject);
    }, 480);
  });
  const cancel = ()=>{ if(timer){ clearTimeout(timer); timer=null; } };
  row.addEventListener('pointerup', cancel);
  row.addEventListener('pointerleave', cancel);
  row.addEventListener('pointercancel', cancel);
  return ()=> fired;
}

function setView(v){ VIEW = v; render(); }

// Vài nơi chạy NỀN (tải thông báo mỗi 60s, đồng bộ ngầm lúc mới mở app...)
// muốn vẽ lại giao diện để hiện dữ liệu mới, nhưng render() luôn xoá sạch
// $app rồi dựng lại từ đầu (xem hàm render() bên dưới) — gọi thẳng render()
// ngay lúc người dùng đang gõ dở thẻ mới thì cái <textarea> đang gõ bị huỷ
// và tạo lại mới tinh: chữ vẫn còn (nhờ addCardDraft) nhưng ô nhập bị mất
// focus, và trên điện thoại nghĩa là bàn phím ảo tự đóng lại — đúng kiểu
// "gõ được một lúc lại mất bàn phím" dù không mất chữ. Hàm này hoãn việc
// vẽ lại tới khi người dùng gõ xong (rời ô đang gõ) hoặc rời hẳn màn Thêm
// thẻ, thay vì ngắt ngang — dùng chung cách kiểm tra "đang gõ" như
// applyUpdate() (xem phần cập nhật Service Worker phía dưới).
let _renderPendingAfterTyping = false;
function renderUnlessTyping(){
  const active = document.activeElement;
  const isTyping = active && (active.tagName==='TEXTAREA' || active.tagName==='INPUT') && document.body.contains(active);
  const isComposingCard = (VIEW === 'add' && addCardDraftHasContent()) || VIEW === 'vocab-add' || VIEW === 'vocab-bulk';
  if(isTyping || isComposingCard){
    if(_renderPendingAfterTyping) return; // đã xếp hàng chờ 1 lượt rồi
    _renderPendingAfterTyping = true;
    const retry = ()=>{ _renderPendingAfterTyping = false; renderUnlessTyping(); };
    if(isTyping) active.addEventListener('blur', retry, {once:true});
    else setTimeout(retry, 5000);
    return;
  }
  render();
}

let _prevRenderSig = null; // used to decide whether to preserve scroll position across a re-render

function currentRenderSig(){
  return [
    VIEW, questionEditorOpen, testSubmissionsOpen, testEditorOpen, testManagerClassroom,
    takeTestOpen, studentTestDetailOpen, testReviewOpen, studentTestListClassroom,
    manageFilterSubjectId
  ];
}

function render(){
  try{ if(VIEW === 'vocab-add') syncVocabAddDraft(); }catch(e){ /* bỏ qua */ }
  const prevMainEl = $app.querySelector('main');
  const prevScrollTop = prevMainEl ? prevMainEl.scrollTop : 0;
  const newSig = currentRenderSig();
  const samePage = _prevRenderSig && _prevRenderSig.length===newSig.length && _prevRenderSig.every((v,i)=>v===newSig[i]);

  $app.innerHTML = '';
  const main = document.createElement('div');
  main.className = samePage ? 'view-root no-replay' : 'view-root view-enter';

  try{
    if(VIEW==='home') main.appendChild(renderHome());
    else if(VIEW==='add') main.appendChild(renderAdd());
    else if(VIEW==='review') main.appendChild(renderReview());
    else if(VIEW==='manage') main.appendChild(renderManage());
    else if(VIEW==='classroom') main.appendChild(renderClassroomView());
    else if(VIEW==='stats') main.appendChild(renderStats());
    else if(VIEW==='match') main.appendChild(renderMatchGame());
    else if(VIEW==='vocab') main.appendChild(renderVocabHome());
    else if(VIEW==='vocab-add') main.appendChild(renderVocabAdd());
    else if(VIEW==='vocab-bulk') main.appendChild(renderVocabBulk());
    else if(VIEW==='vocab-review') main.appendChild(renderVocabReview());
    else if(VIEW==='vocab-stats') main.appendChild(renderVocabStats());
    else if(VIEW==='vocab-text') main.appendChild(renderVocabText());
    else if(VIEW==='vocab-path') main.appendChild(renderVocabPath());
    else if(VIEW==='vocab-backlog') main.appendChild(renderVocabBacklog());
    else if(VIEW==='vocab-lesson') main.appendChild(renderVocabLesson());
    else if(VIEW==='vocab-stress') main.appendChild(renderVocabStressGame());
  }catch(e){
    // Never let a rendering bug in one tab take the whole app (and the
    // tabbar) down with it — fall back to Home so the person isn't stuck.
    console.error('Lỗi khi vẽ giao diện:', e);
    VIEW = 'home';
    subjectModalOpen = false;
    deleteSubjectId = null;
    deleteCardId = null;
    editCardId = null;
    timeModalOpen = false;
    settingsPanelOpen = false;
    main.innerHTML = '';
    try{ main.appendChild(renderHome()); }catch(e2){ /* give up gracefully */ }
  }

  $app.appendChild(main);

  // Các modal/lớp phủ (Cài đặt, xoá bộ thẻ, đổi giờ nhắc...) được bọc riêng
  // trong try/catch: lỡ 1 modal nào đó bị lỗi (ví dụ thiếu 1 biến toàn cục)
  // thì chỉ modal đó không hiện ra, KHÔNG kéo sập luôn thanh tab dưới cùng
  // và nút + phía dưới (trước đây 1 lỗi ở đây làm mất trắng cả 2 thứ đó).
  try{
    if(subjectModalOpen) $app.appendChild(renderSubjectModal());
    if(deleteSubjectId) $app.appendChild(renderDeleteSubjectModal());
    if(deleteCardId) $app.appendChild(renderDeleteCardModal());
    if(editCardId) $app.appendChild(renderEditCardModal());
    if(deleteVocabId) $app.appendChild(renderDeleteVocabModal());
    if(vocabTopicModalOpen) $app.appendChild(renderVocabTopicModal());
    if(vocabFamilyModalOpen) $app.appendChild(renderVocabFamilyModal());
    if(timeModalOpen) $app.appendChild(renderTimeModal());
    if(themeModalOpen) $app.appendChild(renderThemeModal());
    if(settingsPanelOpen) $app.appendChild(renderSettingsPanel());
    if(pendingSyncChoice) $app.appendChild(renderSyncChoiceModal());
    if(authModalOpen) $app.appendChild(renderAuthModal());
    if(notificationsPanelOpen) $app.appendChild(renderNotificationsPanel());
    if(renameModalOpen) $app.appendChild(renderRenameModal());
    if(testConfirm) $app.appendChild(renderTestConfirmModal());
    if(bulkImportOpen) $app.appendChild(renderBulkImportModal());
    if(fileImportOpen) $app.appendChild(renderFileImportModal());
    if(filePreviewOpen) $app.appendChild(renderFilePreviewModal());
    if(classroomConfirm) $app.appendChild(renderClassroomConfirmModal());
    if(classroomMembersView) $app.appendChild(renderClassroomMembersModal());
    if(actionSheetItems) $app.appendChild(renderActionSheet());
  }catch(e){
    console.error('Lỗi khi vẽ 1 lớp phủ (modal):', e);
  }

  if(VIEW!=='review' && VIEW!=='match' && VIEW!=='vocab-review' && VIEW!=='vocab-lesson' && VIEW!=='vocab-stress' && !takeTestOpen){
    $app.appendChild(renderTabbar());
    if(VIEW==='home' || VIEW==='manage'){
      const fab = document.createElement('button');
      fab.className='fab'; fab.textContent='+';
      fab.onclick = ()=>{
        // Nút + luôn tạo bộ thẻ ở cấp cao nhất — muốn tạo bộ thẻ phụ bên
        // trong 1 bộ thẻ cụ thể thì bấm giữ vào bộ thẻ đó → "Tạo bộ thẻ phụ".
        actionSheetItems = [
          { icon:'📚', label:'Tạo bộ thẻ', onClick: ()=>{
              editSubjectId = null; newSubjectParentId = null;
              subjectModalColor = COLORS[DATA.subjects.length % COLORS.length];
              subjectModalCountdownEnabled = false;
              subjectModalCountdownSeconds = 15;
              subjectModalOpen = true; render();
            } },
        ];
        render();
      };
      $app.appendChild(fab);
    } else if(VIEW==='vocab'){
      const fab = document.createElement('button');
      fab.className='fab'; fab.textContent='+';
      fab.onclick = ()=>{
        // Bấm nút + ở Từ vựng Anh → hỏi muốn tạo CHỦ ĐỀ (bộ từ, có thể lồng
        // chủ đề con bên trong — bấm giữ 1 chip chủ đề sẽ hiện "Tạo chủ đề
        // con") hay tạo THẲNG 1 TỪ mới.
        actionSheetItems = [
          { icon:'📚', label:'Tạo chủ đề', onClick: ()=>{
              editVocabTopicId = null; newVocabTopicParentId = null;
              vocabTopicModalOpen = true; render();
            } },
          { icon:'📝', label:'Tạo từ', onClick: ()=>{
              editVocabId = null; addVocabCollocations = []; vocabAddLoadedFor = undefined; resetVocabAddDraft(); setView('vocab-add');
            } },
          { icon:'📥', label:'Thêm nhiều từ cùng lúc', onClick: ()=>{
              vocabBulkRows = []; vocabBulkBusy = false; vocabBulkQuick = false; vocabBulkRemaining = ''; setView('vocab-bulk');
            } },
        ];
        render();
      };
      $app.appendChild(fab);
    }
  }

  const newMainEl = $app.querySelector('main');
  if(newMainEl && samePage) newMainEl.scrollTop = prevScrollTop;
  _prevRenderSig = newSig;

  // Vẽ lại mọi công thức toán ($...$) xuất hiện trong khung nhìn vừa dựng
  // (câu hỏi/đáp án của thẻ, danh sách quản lý, hộp xác nhận xoá...).
  renderMathIn($app);
  renderInlineImages($app);
}

function renderTabbar(){
  const nav = document.createElement('nav');
  nav.className='tabbar';
  const tabs = [
    {id:'home', icon:'◐', label:'Trang chủ'},
    {id:'manage', icon:'▤', label:'Thẻ ghi nhớ'},
    {id:'vocab', icon:'🔤', label:'Từ vựng Anh'},
    {id:'classroom', icon:'🏫', label:'Lớp học'},
    {id:'stats', icon:'✦', label:'Thống kê'},
  ];
  tabs.forEach(t=>{
    const b = document.createElement('button');
    const isActive = t.id==='vocab' ? (VIEW==='vocab'||VIEW==='vocab-add'||VIEW==='vocab-bulk'||VIEW==='vocab-review'||VIEW==='vocab-stats'||VIEW==='vocab-text'||VIEW==='vocab-path'||VIEW==='vocab-lesson'||VIEW==='vocab-backlog'||VIEW==='vocab-stress') : VIEW===t.id;
    b.className = isActive ? 'active' : '';
    b.innerHTML = `<span class="icon">${t.icon}</span><span>${t.label}</span>`;
    b.onclick = ()=>{ if(t.id==='manage') manageFilterSubjectId = null; setView(t.id); };
    nav.appendChild(b);
  });
  return nav;
}

// Thanh streak + cấp độ nhỏ gọn hiện ở đầu trang chủ, bấm vào mở tab Thống
// kê để xem chi tiết huy hiệu.
function buildProgressBar(){
  normalizeProgress();
  const p = DATA.progress;
  const lvl = computeLevel(p.xp);
  const studiedToday = p.lastStudyDate === todayKey();
  const pct = Math.round((lvl.xpIntoLevel / lvl.xpForThisLevel) * 100);

  const bar = document.createElement('div');
  bar.className = 'progress-bar-card';
  bar.innerHTML = `
    <div class="pb-streak ${studiedToday ? 'pb-streak-active' : ''}">
      <span class="pb-flame">🔥</span><span class="pb-streak-num">${p.streak}</span>
    </div>
    <div class="pb-level">
      <div class="pb-level-row"><span>Cấp ${lvl.level}</span><span class="pb-xp">${lvl.xpIntoLevel}/${lvl.xpForThisLevel} XP</span></div>
      <div class="pb-track"><div class="pb-fill" style="width:${pct}%"></div></div>
    </div>
  `;
  bar.onclick = ()=> setView('stats');
  return bar;
}

/* 05-trang-chu-bo-the.js — Tab Trang chủ: cây bộ thẻ lồng nhau (mở/thu gọn kiểu AnkiDroid), hàm emptyState() và escapeHtml() dùng chung
   (Phần 623-764 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

// Thẻ nhắc "Thêm vào Màn hình chính" — chỉ hiện trên iPhone/iPad đang mở
// bằng Safari (chưa cài), tự ẩn vĩnh viễn nếu người dùng bấm ✕ (nhớ qua
// localStorage) hoặc sau khi họ cài xong (isStandaloneMode() sẽ thành true).
function renderIosInstallBanner(){
  const box = document.createElement('div');
  box.className = 'ios-install-banner';
  box.innerHTML = `
    <button class="ios-install-close" aria-label="Đóng">✕</button>
    <div class="ios-install-title">📲 Cài app vào iPhone</div>
    <div class="ios-install-body">
      Bấm nút <strong>Chia sẻ</strong> <span class="mono">⬆️</span> ở thanh dưới Safari
      → chọn <strong>"Thêm vào MH chính"</strong>. Sau khi cài, app mở toàn màn hình,
      có icon riêng, và dùng được thông báo nhắc ôn đúng giờ (tính năng này không
      chạy được khi chỉ mở qua tab Safari).
    </div>
  `;
  box.querySelector('.ios-install-close').onclick = dismissIosBanner;
  return box;
}

/* ---------------- HOME ---------------- */
function renderHome(){
  const wrap = document.createElement('div');
  wrap.style.display='contents';

  const header = document.createElement('header');
  header.className='topbar';
  header.innerHTML = `
    <h1 class="display">Ôn tập</h1>
    <div style="display:flex; align-items:center; gap:12px;">
      <span class="date">${todayLabel()}</span>
    </div>
  `;
  if(AUTH.token) header.querySelector('div').appendChild(renderBellButton());
  const gearBtn = document.createElement('button');
  gearBtn.className = 'gear-btn'; gearBtn.setAttribute('aria-label','Cài đặt'); gearBtn.setAttribute('title','Cài đặt');
  gearBtn.textContent = '⚙';
  gearBtn.onclick = ()=>{ settingsPanelOpen = true; settingsPanelFresh = true; render(); };
  header.querySelector('div').appendChild(gearBtn);
  wrap.appendChild(header);

  const main = document.createElement('main');
  const totalDue = dueCards().length;

  if(isIOSDevice() && !isStandaloneMode() && !iosBannerDismissed){
    main.appendChild(renderIosInstallBanner());
  }

  main.appendChild(buildProgressBar());

  const hero = document.createElement('div');
  hero.className='hero-card';
  hero.innerHTML = `
    <div class="hero-number">${totalDue}</div>
    <div class="hero-label">thẻ đến hạn ôn hôm nay</div>
    <button class="hero-btn" ${totalDue===0?'disabled':''}>${totalDue===0 ? 'Đã ôn hết — quay lại sau' : 'Bắt đầu ôn tập →'}</button>
  `;
  hero.querySelector('button').onclick = ()=>{
    if(totalDue===0) return;
    sessionSubjectFilter = null;
    startReview();
  };
  main.appendChild(hero);

  const label = document.createElement('div');
  label.className='section-label';
  label.textContent = 'Bộ thẻ';
  main.appendChild(label);

  const topLevel = childSubjects(null);
  if(topLevel.length===0){
    main.appendChild(emptyState('📚','Chưa có bộ thẻ nào. Nhấn nút + để tạo bộ thẻ đầu tiên.'));
  } else {
    renderSubjectTree(main, null, 0);
  }

  wrap.appendChild(main);
  return wrap;
}

// Vẽ danh sách bộ thẻ dạng cây lồng nhau (giống AnkiDroid): mỗi bộ thẻ có
// bộ thẻ phụ sẽ có mũi tên ▶ để mở/thu gọn ngay tại chỗ, thay vì bấm vào để
// chuyển sang trang khác. Gọi đệ quy cho các cấp con khi đang mở rộng.
function renderSubjectTree(main, parentId, depth){
  const children = childSubjects(parentId);
  children.forEach(s=>{
    const count = subtreeCardCount(s.id);
    const kids = childSubjects(s.id).length;
    const due = dueCards(s.id).length;
    const isOpen = expandedSubjects.has(s.id);

    const row = document.createElement('div');
    row.className='subject-row';
    row.style.paddingLeft = (6 + depth*20) + 'px';

    const expandBtn = document.createElement('button');
    expandBtn.type = 'button';
    if(kids>0){
      expandBtn.className = 'subject-expand' + (isOpen ? ' open' : '');
      expandBtn.textContent = '▶';
      expandBtn.setAttribute('aria-label', isOpen ? 'Thu gọn bộ thẻ phụ' : 'Mở bộ thẻ phụ');
      expandBtn.onclick = (e)=>{
        e.stopPropagation();
        toggleSubjectExpanded(s.id);
        render();
      };
    } else {
      expandBtn.className = 'subject-expand-spacer';
      expandBtn.tabIndex = -1;
      expandBtn.disabled = true;
    }
    row.appendChild(expandBtn);

    const dot = document.createElement('span');
    dot.className='subject-dot';
    dot.style.background = s.color;
    row.appendChild(dot);

    const info = document.createElement('div');
    info.className='subject-info';
    info.innerHTML = `
      <div class="subject-name">${escapeHtml(s.name)}</div>
      <div class="subject-meta">${count} thẻ${kids>0 ? ' · '+kids+' bộ thẻ phụ' : ''}</div>
    `;
    row.appendChild(info);

    const dueBtn = document.createElement('button');
    dueBtn.type = 'button';
    dueBtn.className = 'subject-due' + (due===0 ? ' zero' : '');
    dueBtn.textContent = due>0 ? due+' đến hạn' : '✓';
    dueBtn.onclick = (e)=>{
      e.stopPropagation();
      if(due===0) return;
      sessionSubjectFilter = s.id;
      startReview();
    };
    row.appendChild(dueBtn);

    const wasLongPress = attachDeckLongPress(row, s);
    row.onclick = ()=>{
      if(wasLongPress()) return;
      // Giống AnkiDroid: bấm vào 1 bộ thẻ là ôn luôn nếu có thẻ đến hạn;
      // nếu không thì mở/thu gọn bộ thẻ phụ bên trong (nếu có).
      if(due>0){ sessionSubjectFilter = s.id; startReview(); }
      else if(kids>0){ toggleSubjectExpanded(s.id); render(); }
    };

    main.appendChild(row);

    if(kids>0 && isOpen){
      renderSubjectTree(main, s.id, depth+1);
    }
  });
}

function emptyState(glyph, text){
  const d = document.createElement('div');
  d.className='empty-state';
  d.innerHTML = `<div class="glyph">${glyph}</div><p>${text}</p>`;
  return d;
}

function escapeHtml(s){
  return (s||'').replace(/[&<>"']/g, m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
}

/* 06-cong-thuc-toan.js — Cloze (điền vào chỗ trống) + các hàm tiện ích nhỏ dùng chung (person label, định dạng ngày giờ...)
   (Phần 765-1025 của app.js gốc, tách ra để dễ tìm & dễ sửa — đã bỏ phần soạn công thức toán học theo yêu cầu, giữ lại renderMathIn() phòng khi có thẻ cũ còn chứa $...$.) */

/* ---------------- Công thức toán học (KaTeX) — không còn ô soạn riêng nữa,
   chỉ giữ hàm vẽ này để các thẻ CŨ (nếu có) từng chứa $...$ vẫn hiển thị
   đúng. Không có gì trong giao diện soạn thẻ tạo ra $...$ mới nữa. */
function renderMathIn(el){
  if(!el || typeof window.renderMathInElement !== 'function') return;
  try{
    window.renderMathInElement(el, {
      delimiters: [
        {left:'$$', right:'$$', display:true},
        {left:'\\[', right:'\\]', display:true},
        {left:'$', right:'$', display:false},
        {left:'\\(', right:'\\)', display:false}
      ],
      throwOnError:false,
      ignoredTags:['script','noscript','style','textarea','pre']
    });
  }catch(e){ /* đừng để lỗi vẽ công thức làm hỏng cả giao diện */ }
}

// Vẽ lại các công thức "kiểu cũ" (MathType/OLE, xem docxExtractOleEquationImages) đã
// được nhúng dưới dạng {{IMG:WxH|data:image/png;base64,...}} lúc nhập đề — escapeHtml()
// không đụng tới các ký tự này nên marker vẫn còn nguyên trong text; ở đây chỉ quét các
// text node bên trong el rồi thay bằng <img> thật, không innerHTML nguyên khối (an toàn,
// không tạo lỗ hổng chèn HTML từ nội dung câu hỏi). W,H là kích thước HIỂN THỊ (px) đã
// tính sẵn lúc nhập — đặt thẳng làm thuộc tính width/height của <img> để mỗi công thức
// hiện đúng theo tỉ lệ THẬT của nó (phân số/căn tự nhiên cao hơn 1 dòng chữ đơn — không
// ép về cùng 1 chiều cao bằng CSS như bản trước, đó chính là lỗi làm phân số bị bóp nhỏ).
const IMG_MARKER_RE = /\{\{IMG:(\d+)x(\d+)\|(data:image\/(?:png|jpe?g|gif);base64,[A-Za-z0-9+/=]+)\}\}/g;
function renderInlineImages(el){
  if(!el) return;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
  const toReplace = [];
  let node;
  while((node = walker.nextNode())){
    IMG_MARKER_RE.lastIndex = 0;
    if(IMG_MARKER_RE.test(node.nodeValue)) toReplace.push(node);
  }
  toReplace.forEach(node=>{
    const text = node.nodeValue;
    const frag = document.createDocumentFragment();
    let lastIndex = 0, m;
    IMG_MARKER_RE.lastIndex = 0;
    while((m = IMG_MARKER_RE.exec(text))){
      if(m.index > lastIndex) frag.appendChild(document.createTextNode(text.slice(lastIndex, m.index)));
      const img = document.createElement('img');
      img.src = m[3];
      img.width = parseInt(m[1], 10);
      img.height = parseInt(m[2], 10);
      img.alt = 'công thức';
      img.className = 'eq-img';
      frag.appendChild(img);
      lastIndex = m.index + m[0].length;
    }
    if(lastIndex < text.length) frag.appendChild(document.createTextNode(text.slice(lastIndex)));
    node.parentNode.replaceChild(frag, node);
  });
}

/* ---------------- Điền vào chỗ trống (Cloze) ----------------
   Bôi đen 1 từ/cụm từ trong câu rồi bấm "🕳 Ẩn từ" sẽ đánh dấu nó thành 1
   chỗ trống có số thứ tự (c1, c2, ...). Khi lưu, MỖI chỗ trống trở thành
   1 thẻ ôn tập RIÊNG (giống Anki): thẻ đó ẩn đúng từ của nó, còn các chỗ
   trống khác trong cùng câu vẫn hiện chữ bình thường (làm ngữ cảnh). Cách
   này buộc não phải "nhớ ra" thay vì chỉ "nhận ra" — hiệu quả ghi nhớ cao
   hơn hẳn so với lật thẻ thông thường. Được lưu ngay trong chuỗi văn bản
   bằng cú pháp {{c1::từ bị ẩn}}. */
function nextClozeIndex(text){
  const indices = clozeIndicesOf(text);
  return indices.length ? Math.max(...indices) + 1 : 1;
}
// field ở đây là 1 <textarea> thường — dùng selectionStart/selectionEnd
// (API chuẩn của textarea) nên hoạt động ổn định trên mọi trình duyệt/điện thoại.
function wrapSelectionAsCloze(field){
  const start = field.selectionStart, end = field.selectionEnd;
  if(start === end){
    toast('Hãy bôi đen từ/cụm từ cần ẩn trước, rồi bấm nút này');
    return;
  }
  const selected = field.value.slice(start, end);
  if(!selected.trim()){
    toast('Hãy bôi đen từ/cụm từ cần ẩn trước, rồi bấm nút này');
    return;
  }
  const snippet = '{{c' + nextClozeIndex(field.value) + '::' + selected + '}}';
  field.value = field.value.slice(0, start) + snippet + field.value.slice(end);
  const cursor = start + snippet.length;
  field.focus();
  field.setSelectionRange(cursor, cursor);
}

// Tách 1 chuỗi có chứa {{cN::đáp án}} thành từng đoạn — dùng chung cho mọi
// nơi cần hiện/ẩn chỗ trống (ôn tập, danh sách quản lý, trò chơi ghép thẻ...).
function parseClozeParts(text){
  const parts = [];
  const re = /\{\{c(\d+)::([\s\S]*?)\}\}/g;
  let last = 0, m;
  while((m = re.exec(text||''))){
    if(m.index > last) parts.push({type:'text', value:text.slice(last, m.index)});
    parts.push({type:'cloze', index: parseInt(m[1],10), answer: m[2]});
    last = re.lastIndex;
  }
  if(last < (text||'').length) parts.push({type:'text', value:text.slice(last)});
  return parts;
}
// Các số thứ tự chỗ trống có trong 1 câu (không trùng lặp, tăng dần).
function clozeIndicesOf(text){
  const set = new Set();
  parseClozeParts(text).forEach(p=>{ if(p.type==='cloze') set.add(p.index); });
  return Array.from(set).sort((a,b)=>a-b);
}
// Đáp án (chữ bị ẩn) của đúng 1 số thứ tự cụ thể trong câu.
function clozeAnswerAt(text, idx){
  const found = parseClozeParts(text).find(p=>p.type==='cloze' && p.index===idx);
  return found ? found.answer : '';
}
// Dựng HTML để hiện câu cloze: chỗ trống mang đúng số idx thì ẩn đi (hoặc
// hiện đáp án có tô đậm nếu revealTarget=true), các chỗ trống KHÁC trong
// cùng câu luôn hiện chữ thật (làm ngữ cảnh, không phải thứ đang được hỏi).
function clozeDisplayHtml(text, idx, revealTarget){
  return parseClozeParts(text).map(p=>{
    if(p.type==='text') return escapeHtml(p.value);
    if(p.index === idx){
      return revealTarget
        ? `<mark class="cloze-answer">${escapeHtml(p.answer)}</mark>`
        : `<span class="cloze-gap">[...]</span>`;
    }
    return escapeHtml(p.answer);
  }).join('');
}
// Bản chữ thường (không HTML) của câu hỏi, dùng làm nhãn nút trong trò
// chơi Ghép thẻ — chỗ trống đang hỏi hiện thành "_____", chỗ khác hiện chữ thật.
function clozeQuestionPlainText(text, idx){
  return parseClozeParts(text).map(p=>{
    if(p.type==='text') return p.value;
    return p.index===idx ? '_____' : p.answer;
  }).join('').trim();
}

// Nội dung càng dài thì chữ trong thẻ ôn tập càng nhỏ lại, để một đoạn dài
// không chiếm hết chỗ của thẻ (KaTeX $...$ được trừ bớt độ dài vì phần lớn
// là mã nguồn, không phải chữ hiển thị thật).
function reviewSizeClass(text){
  const len = (text||'').replace(/\$[^$]*\$/g, (m)=>m.slice(0, Math.ceil(m.length/3))).length;
  if(len > 200) return 'size-xs';
  if(len > 110) return 'size-sm';
  if(len > 55) return 'size-md';
  return '';
}

// Chuẩn hoá 1 chuỗi để so khớp khi chấm "Gõ đáp án"/trắc nghiệm — viết
// thường, gộp khoảng trắng thừa, bỏ khoảng trắng 2 đầu.
function normalizeForCompare(s){
  return (s||'')
    .toLowerCase()
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
}
// Đáp án "đúng" của 1 thẻ, dùng cho cả chế độ Gõ đáp án và Trắc nghiệm nhanh.
function correctAnswerText(card){
  return (card.type==='cloze') ? clozeAnswerAt(card.front, card.clozeIndex) : card.back;
}

// Xây 1 ô nhập nội dung thẻ: 1 <textarea> gõ chữ bình thường, không có
// thanh công cụ gì thêm — trừ khi opts.clozeButton=true thì có thêm đúng
// 1 nút "🕳 Ẩn từ" để đánh dấu chỗ trống (dùng cho thẻ kiểu Điền từ).
function buildCardTextarea(fieldId, placeholder, opts){
  opts = opts || {};
  const wrap = document.createElement('div');

  const field = document.createElement('textarea');
  field.id = fieldId;
  field.className = 'card-input';
  field.placeholder = placeholder || '';
  field.rows = 3;

  // draftKey: gắn ô nhập này với addCardDraft.<draftKey> để chữ đang gõ
  // sống sót qua mọi lần render() lại (xem giải thích ở khai báo addCardDraft
  // phía trên) — điền lại chữ cũ ngay khi tạo textarea, và lưu lại mỗi khi
  // người dùng gõ thêm.
  if(opts.draftKey){
    field.value = addCardDraft[opts.draftKey] || '';
    const syncDraft = ()=>{
      addCardDraft[opts.draftKey] = field.value;
      addCardDraft.type = addCardType;
      addCardDraft.subjectId = addSubjectChoice;
      saveAddCardDraft();
    };
    field.addEventListener('input', syncDraft);
    opts._syncDraft = syncDraft; // dùng lại bên dưới cho nút "Ẩn từ"
  }

  if(opts.clozeButton){
    const toolbar = document.createElement('div');
    toolbar.className = 'math-toolbar';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'math-btn math-btn-cloze math-btn-wide';
    btn.textContent = '🕳 Ẩn từ';
    btn.title = 'Bôi đen từ/cụm từ cần ẩn rồi bấm nút này';
    // preventDefault ở mousedown để ô nhập không bị mất focus/vị trí con
    // trỏ trước khi kịp đánh dấu chỗ trống.
    btn.onmousedown = (e)=> e.preventDefault();
    btn.onclick = (e)=>{
      e.preventDefault();
      wrapSelectionAsCloze(field);
      // wrapSelectionAsCloze gán thẳng field.value nên không tự nổ sự kiện
      // 'input' — đồng bộ tay vào draft để không mất phần vừa đánh dấu.
      if(opts._syncDraft) opts._syncDraft();
    };
    toolbar.appendChild(btn);
    wrap.appendChild(toolbar);
  }

  wrap.appendChild(field);
  return {wrap, field};
}

// Always prefer a real display name over an email address anywhere a person
// is shown (teacher on a class card, student in a roster/score list...).
// Falls back to email only if the server hasn't sent a name for that person yet.
function personLabel(p){
  if(!p) return '';
  if(p.name) return p.name;
  return p.email || '';
}
// Short initials for a small round avatar chip, from a name or an email.
function initialsOf(p){
  const label = personLabel(p);
  if(!label) return '?';
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if(parts.length>1) return (parts[0][0]+parts[parts.length-1][0]).toUpperCase();
  return label.slice(0,2).toUpperCase();
}
// epoch-ms <-> the string format <input type="datetime-local"> needs/gives,
// both always in the browser's local time zone (no explicit TZ in either).
function toDatetimeLocalValue(ms){
  if(!ms) return '';
  const d = new Date(ms);
  const pad = n => String(n).padStart(2,'0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function formatDeadline(ms){
  if(!ms) return '';
  const d = new Date(ms);
  const pad = n => String(n).padStart(2,'0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth()+1)}/${d.getFullYear()}`;
}


/* 07-them-the-va-bo-the.js — Màn hình Thêm thẻ, modal Tạo/Đổi tên bộ thẻ, modal Xoá bộ thẻ, modal Xoá thẻ
   (Phần 1026-1322 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

/* ---------------- ADD ---------------- */
function renderAdd(){
  const wrap = document.createElement('div');
  wrap.style.display='contents';

  const header = document.createElement('header');
  header.className='topbar';
  header.innerHTML = `<h1 class="display">Thẻ mới</h1>`;
  wrap.appendChild(header);

  const main = document.createElement('main');

  const back = document.createElement('button');
  back.className='back-link'; back.textContent='← Quay lại';
  back.onclick = ()=>{
    // Bấm "Quay lại" là chủ động huỷ — khác với việc bị mất chữ ngoài ý
    // muốn mà bản sửa này đang chặn, nên ở đây vẫn dọn bản nháp như cũ.
    clearAddCardDraft();
    setView('home');
  };
  main.appendChild(back);

  // Loại thẻ + Bộ thẻ — 2 hàng chọn gọn, gộp chung 1 khối (giống kiểu
  // "Loại: ... / Bộ: ..." của AnkiDroid) thay cho dãy chip xuống dòng dài.
  const group = document.createElement('div');
  group.className = 'select-row-group';

  // -- Loại thẻ --
  const rowType = document.createElement('label');
  rowType.className = 'select-row';
  const typeOptions = [
    {id:'basic', label:'🔄 Lật thẻ'},
    {id:'cloze', label:'🕳 Điền từ'},
  ];
  rowType.innerHTML = `
    <span class="select-row-label">Loại</span>
    <span class="select-row-value">${typeOptions.find(t=>t.id===addCardType).label}</span>
  `;
  const typeSelect = document.createElement('select');
  typeSelect.className = 'select-row-input';
  typeOptions.forEach(t=>{
    const opt = document.createElement('option');
    opt.value = t.id; opt.textContent = t.label;
    if(t.id===addCardType) opt.selected = true;
    typeSelect.appendChild(opt);
  });
  typeSelect.onchange = ()=>{ addCardType = typeSelect.value; render(); };
  rowType.appendChild(typeSelect);
  group.appendChild(rowType);

  // -- Bộ thẻ --
  const rowSub = document.createElement('label');
  rowSub.className = 'select-row';
  const currentSubject = addSubjectChoice ? subjectById(addSubjectChoice) : null;
  rowSub.innerHTML = `
    <span class="select-row-label">Bộ</span>
    <span class="select-row-value">${currentSubject ? escapeHtml(subjectPath(currentSubject.id).map(x=>x.name).join(' › ')) : 'Chọn bộ thẻ…'}</span>
  `;
  const subSelect = document.createElement('select');
  subSelect.className = 'select-row-input';
  if(!DATA.subjects.length){
    const placeholder = document.createElement('option');
    placeholder.value=''; placeholder.textContent='(Chưa có bộ thẻ nào)'; placeholder.disabled=true; placeholder.selected=true;
    subSelect.appendChild(placeholder);
  }
  DATA.subjects.forEach(s=>{
    const opt = document.createElement('option');
    opt.value = s.id; opt.textContent = subjectPath(s.id).map(x=>x.name).join(' › ');
    if(s.id===addSubjectChoice) opt.selected = true;
    subSelect.appendChild(opt);
  });
  const newOpt = document.createElement('option');
  newOpt.value = '__new__'; newOpt.textContent = '+ Bộ thẻ mới…';
  subSelect.appendChild(newOpt);
  subSelect.onchange = ()=>{
    if(subSelect.value==='__new__'){
      newSubjectParentId = null;
      subjectModalColor = COLORS[DATA.subjects.length % COLORS.length];
      subjectModalCountdownEnabled = false;
      subjectModalCountdownSeconds = 15;
      subjectModalOpen = true;
      render();
      return;
    }
    addSubjectChoice = subSelect.value; render();
  };
  rowSub.appendChild(subSelect);
  group.appendChild(rowSub);

  main.appendChild(group);

  if(addCardType === 'cloze'){
    const fCloze = document.createElement('div');
    fCloze.className = 'field';
    fCloze.innerHTML = `<label>Câu văn — bôi đen từ/cụm từ cần ẩn rồi bấm "🕳 Ẩn từ"</label>`;
    main.appendChild(fCloze);
    const clozeBuilt = buildCardTextarea('clozeInput', 'Ví dụ: Nước sôi ở 100 độ C.', {clozeButton:true, draftKey:'cloze'});
    fCloze.appendChild(clozeBuilt.wrap);
    const clozeHint = document.createElement('p');
    clozeHint.style.cssText = 'color:var(--ink-faint); font-size:12px; margin:8px 2px 0; line-height:1.5;';
    clozeHint.textContent = 'Mỗi chỗ đã ẩn sẽ trở thành 1 thẻ ôn tập riêng — bấm vào 1 chỗ đã ẩn để bỏ đánh dấu nếu lỡ tay.';
    main.appendChild(clozeHint);

    const saveBtn = document.createElement('button');
    saveBtn.className = 'save-btn';
    saveBtn.textContent = 'Lưu thẻ điền từ';
    saveBtn.onclick = async ()=>{
      const field = document.getElementById('clozeInput');
      const text = field.value.trim();
      if(!addSubjectChoice){ toast('Hãy chọn hoặc tạo một bộ thẻ'); return; }
      const indices = clozeIndicesOf(text);
      if(!text || indices.length===0){
        toast('Hãy bôi đen ít nhất 1 từ/cụm từ để ẩn trước khi lưu');
        return;
      }
      indices.forEach(idx=>{
        DATA.cards.push({id:uid(), subjectId:addSubjectChoice, type:'cloze', front:text, back:'', clozeIndex:idx, ease:2.5, interval:0, reps:0, due:Date.now()});
      });
      await saveData();
      clearAddCardDraft();
      toast(indices.length>1 ? `Đã lưu ${indices.length} thẻ điền từ ✓` : 'Đã lưu thẻ điền từ ✓');
      render();
    };
    main.appendChild(saveBtn);

    wrap.appendChild(main);
    return wrap;
  }

  // front field
  const fFront = document.createElement('div');
  fFront.className='field';
  fFront.innerHTML = `<label>Mặt trước — Câu hỏi / công thức</label>`;
  main.appendChild(fFront);
  const frontBuilt = buildCardTextarea('frontInput', 'Ví dụ: Định luật II Newton là gì?', {draftKey:'front'});
  fFront.appendChild(frontBuilt.wrap);

  const fBack = document.createElement('div');
  fBack.className='field';
  fBack.innerHTML = `<label>Mặt sau — Đáp án / giải thích</label>`;
  main.appendChild(fBack);
  const backBuilt = buildCardTextarea('backInput', 'Ví dụ: F = m.a  (Lực = khối lượng × gia tốc)', {draftKey:'back'});
  fBack.appendChild(backBuilt.wrap);

  const saveBtn = document.createElement('button');
  saveBtn.className='save-btn';
  saveBtn.textContent = 'Lưu thẻ';
  saveBtn.onclick = async ()=>{
    const front = document.getElementById('frontInput').value.trim();
    const back = document.getElementById('backInput').value.trim();
    if(!addSubjectChoice){ toast('Hãy chọn hoặc tạo một bộ thẻ'); return; }
    if(!front || !back){ toast('Hãy điền cả hai mặt của thẻ'); return; }
    DATA.cards.push({id:uid(), subjectId:addSubjectChoice, type:'basic', front, back, ease:2.5, interval:0, reps:0, due:Date.now()});
    await saveData();
    clearAddCardDraft();
    toast('Đã lưu thẻ ✓');
    render();
  };
  main.appendChild(saveBtn);

  wrap.appendChild(main);
  return wrap;
}

/* ---------------- NEW SUBJECT MODAL ---------------- */
function renderSubjectModal(){
  const overlay = document.createElement('div');
  overlay.className = 'modal-backdrop';
  overlay.onclick = (e)=>{ if(e.target===overlay){ subjectModalOpen=false; editSubjectId=null; render(); } };

  const editing = !!editSubjectId;
  const editingSubject = editing ? subjectById(editSubjectId) : null;
  const title = editing ? 'Đổi tên bộ thẻ' : (newSubjectParentId ? 'Bộ thẻ phụ mới' : 'Bộ thẻ mới');
  const parentHint = (!editing && newSubjectParentId) ? subjectById(newSubjectParentId) : null;

  const card = document.createElement('div');
  card.className = 'modal-card';
  card.innerHTML = `
    <div class="modal-title display">${title}</div>
    ${parentHint ? `<p style="color:var(--ink-faint); font-size:12px; margin:-14px 0 16px;">Trong "${escapeHtml(parentHint.name)}"</p>` : ''}
    <div class="field" style="margin-bottom:20px;">
      <label>Tên bộ thẻ</label>
      <input type="text" id="newSubjectInput" placeholder="Ví dụ: Hoá học" value="${editingSubject ? escapeHtml(editingSubject.name) : ''}">
    </div>
    <div class="field" style="margin-bottom:4px;">
      <label>Màu sắc</label>
      <div class="color-picker" id="colorPicker"></div>
    </div>
    <div class="field" style="margin-top:20px; margin-bottom:4px;">
      <label>Đếm ngược khi làm Trắc nghiệm nhanh</label>
    </div>
    <div class="toggle-row" id="countdownRow">
      <div class="tr-text">
        <div class="tr-title">⏱ Bật đếm ngược</div>
        <div class="tr-sub">Chỉ áp dụng cho Trắc nghiệm nhanh — Lật thẻ và Gõ đáp án không giới hạn giờ.</div>
      </div>
      <label class="switch">
        <input type="checkbox" id="countdownCheckbox" ${subjectModalCountdownEnabled ? 'checked' : ''}>
        <span class="track"></span>
      </label>
    </div>
    <div class="field" id="countdownSecondsField" style="margin-top:12px; display:${subjectModalCountdownEnabled ? 'block' : 'none'};">
      <label>Số giây mỗi câu</label>
      <div class="color-picker" id="countdownSecondsPicker" style="gap:8px;"></div>
    </div>
  `;

  const colorPicker = card.querySelector('#colorPicker');
  COLORS.forEach(c=>{
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'color-dot' + (c===subjectModalColor ? ' active' : '');
    dot.style.background = c;
    dot.onclick = ()=>{
      subjectModalColor = c;
      colorPicker.querySelectorAll('.color-dot').forEach(d=>d.classList.remove('active'));
      dot.classList.add('active');
    };
    colorPicker.appendChild(dot);
  });

  const secondsField = card.querySelector('#countdownSecondsField');
  const secondsPicker = card.querySelector('#countdownSecondsPicker');
  [10, 15, 20, 30].forEach(sec=>{
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip' + (sec===subjectModalCountdownSeconds ? ' active' : '');
    btn.textContent = sec + 's';
    btn.onclick = ()=>{
      subjectModalCountdownSeconds = sec;
      secondsPicker.querySelectorAll('.chip').forEach(b=>b.classList.remove('active'));
      btn.classList.add('active');
    };
    secondsPicker.appendChild(btn);
  });

  card.querySelector('#countdownCheckbox').onchange = (e)=>{
    subjectModalCountdownEnabled = e.target.checked;
    secondsField.style.display = subjectModalCountdownEnabled ? 'block' : 'none';
  };

  const btnRow = document.createElement('div');
  btnRow.style.display = 'flex';
  btnRow.style.gap = '10px';
  btnRow.style.marginTop = '22px';

  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'save-btn';
  cancelBtn.style.background = 'var(--bg-elev)';
  cancelBtn.style.color = 'var(--white)';
  cancelBtn.style.border = '1px solid var(--line)';
  cancelBtn.textContent = 'Huỷ';
  cancelBtn.onclick = ()=>{ subjectModalOpen=false; editSubjectId=null; render(); };

  const saveBtn = document.createElement('button');
  saveBtn.className = 'save-btn';
  saveBtn.style.background = 'var(--teal)';
  saveBtn.textContent = editing ? 'Lưu' : (newSubjectParentId ? 'Tạo bộ thẻ phụ' : 'Tạo bộ thẻ');
  saveBtn.onclick = async ()=>{
    const name = card.querySelector('#newSubjectInput').value.trim();
    if(!name){ toast('Hãy nhập tên bộ thẻ'); return; }
    if(editing){
      const s = subjectById(editSubjectId);
      if(s){
        s.name = name; s.color = subjectModalColor;
        s.countdownEnabled = subjectModalCountdownEnabled;
        s.countdownSeconds = subjectModalCountdownSeconds;
      }
      editSubjectId = null;
    } else {
      const s = {
        id:uid(), name, color: subjectModalColor, parentId: newSubjectParentId||null,
        countdownEnabled: subjectModalCountdownEnabled, countdownSeconds: subjectModalCountdownSeconds,
      };
      DATA.subjects.push(s);
      addSubjectChoice = s.id;
    }
    subjectModalOpen = false;
    await saveData();
    toast(editing ? 'Đã lưu ✓' : 'Đã tạo bộ thẻ ✓');
    render();
  };

  btnRow.appendChild(cancelBtn);
  btnRow.appendChild(saveBtn);
  card.appendChild(btnRow);
  overlay.appendChild(card);

  requestAnimationFrame(()=>{
    const input = card.querySelector('#newSubjectInput');
    if(input) input.focus();
    input.onkeydown = (e)=>{ if(e.key==='Enter') saveBtn.click(); };
  });

  return overlay;
}

/* ---------------- DELETE SUBJECT MODAL ---------------- */
function renderDeleteSubjectModal(){
  const subject = subjectById(deleteSubjectId);
  const overlay = document.createElement('div');
  overlay.className = 'modal-backdrop';
  overlay.onclick = (e)=>{ if(e.target===overlay){ deleteSubjectId=null; render(); } };

  const card = document.createElement('div');
  card.className = 'modal-card';

  if(!subject){
    deleteSubjectId = null;
    return overlay;
  }

  const cardCount = subtreeCardCount(subject.id);
  const kidsCount = childSubjects(subject.id).length;

  card.innerHTML = `
    <div class="modal-title display">Xoá "${escapeHtml(subject.name)}"?</div>
    <p style="color:var(--ink-soft); font-size:14px; line-height:1.6; margin:0 0 4px;">
      ${cardCount > 0 || kidsCount > 0
        ? `Mục này có <strong>${cardCount} thẻ</strong>${kidsCount>0 ? ` và <strong>${kidsCount} mục con</strong>` : ''}. Xoá sẽ xoá luôn toàn bộ bên trong (kể cả các mục con lồng bên trong nó). Hành động này không thể hoàn tác.`
        : `Mục này chưa có thẻ hay mục con nào. Hành động này không thể hoàn tác.`}
    </p>
  `;

  const btnRow = document.createElement('div');
  btnRow.style.display = 'flex';
  btnRow.style.gap = '10px';
  btnRow.style.marginTop = '22px';

  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'save-btn';
  cancelBtn.style.background = 'var(--bg-elev)';
  cancelBtn.style.color = 'var(--white)';
  cancelBtn.style.border = '1px solid var(--line)';
  cancelBtn.textContent = 'Huỷ';
  cancelBtn.onclick = ()=>{ deleteSubjectId=null; render(); };

  const delBtn = document.createElement('button');
  delBtn.className = 'save-btn';
  delBtn.style.background = 'var(--coral)';
  delBtn.style.color = '#3a0d13';
  delBtn.textContent = 'Xoá bộ thẻ';
  delBtn.onclick = async ()=>{
    const id = deleteSubjectId;
    deleteSubjectCascade(id);
    if(addSubjectChoice===id) addSubjectChoice = null;
    if(sessionSubjectFilter===id) sessionSubjectFilter = null;
    expandedSubjects.delete(id);
    saveExpandedSubjects();
    deleteSubjectId = null;
    await saveData();
    toast('Đã xoá ✓');
    render();
  };

  btnRow.appendChild(cancelBtn);
  btnRow.appendChild(delBtn);
  card.appendChild(btnRow);
  overlay.appendChild(card);
  return overlay;
}

/* ---------------- DELETE CARD MODAL ---------------- */
function renderDeleteCardModal(){
  const c = DATA.cards.find(x=>x.id===deleteCardId);
  const overlay = document.createElement('div');
  overlay.className = 'modal-backdrop';
  overlay.onclick = (e)=>{ if(e.target===overlay){ deleteCardId=null; render(); } };

  const card = document.createElement('div');
  card.className = 'modal-card';

  if(!c){
    deleteCardId = null;
    return overlay;
  }

  card.innerHTML = `
    <div class="modal-title display">Xoá thẻ này?</div>
    <p style="color:var(--ink-soft); font-size:14px; line-height:1.6; margin:0 0 4px;">
      Hành động này không thể hoàn tác.
    </p>
    <div style="background:var(--bg-elev); border:1px solid var(--line); border-radius:12px; padding:14px; margin-top:14px;">
      ${c.type==='cloze'
        ? `<div style="font-size:14px; font-weight:600; line-height:1.4;">${clozeDisplayHtml(c.front, c.clozeIndex, false)}</div>
           <div style="font-size:13px; color:var(--ink-faint); margin-top:6px; line-height:1.4;">Đáp án: ${escapeHtml(clozeAnswerAt(c.front, c.clozeIndex))}</div>`
        : `<div style="font-size:14px; font-weight:600; line-height:1.4;">${escapeHtml(c.front)}</div>
           <div style="font-size:13px; color:var(--ink-faint); margin-top:6px; line-height:1.4;">${escapeHtml(c.back)}</div>`}
    </div>
  `;

  const btnRow = document.createElement('div');
  btnRow.style.display = 'flex';
  btnRow.style.gap = '10px';
  btnRow.style.marginTop = '22px';

  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'save-btn';
  cancelBtn.style.background = 'var(--bg-elev)';
  cancelBtn.style.color = 'var(--white)';
  cancelBtn.style.border = '1px solid var(--line)';
  cancelBtn.textContent = 'Huỷ';
  cancelBtn.onclick = ()=>{ deleteCardId=null; render(); };

  const delBtn = document.createElement('button');
  delBtn.className = 'save-btn';
  delBtn.style.background = 'var(--coral)';
  delBtn.style.color = '#3a0d13';
  delBtn.textContent = 'Xoá thẻ';
  delBtn.onclick = async ()=>{
    const id = deleteCardId;
    DATA.cards = DATA.cards.filter(x=>x.id!==id);
    deleteCardId = null;
    await saveData();
    toast('Đã xoá thẻ ✓');
    render();
  };

  btnRow.appendChild(cancelBtn);
  btnRow.appendChild(delBtn);
  card.appendChild(btnRow);
  overlay.appendChild(card);
  return overlay;
}

/* ---------------- SỬA THẺ (modal) ----------------
   Mở từ danh sách "Thẻ ghi nhớ" (nút ✎) hoặc ngay trong lúc ôn tập (nút ✎
   ở thanh trên) khi phát hiện viết sai. Thẻ thường: sửa thẳng 2 mặt.
   Thẻ điền từ: sửa nguyên câu có đánh dấu {{cN::đáp án}} — nhiều thẻ có
   thể cùng chung 1 câu gốc (mỗi chỗ trống là 1 thẻ riêng), nên khi lưu sẽ
   đồng bộ câu mới cho TẤT CẢ các thẻ anh em đó, và tự tạo thêm thẻ mới nếu
   người dùng đánh dấu thêm chỗ trống mới ngay trong lúc sửa. */
function renderEditCardModal(){
  const overlay = document.createElement('div');
  overlay.className = 'modal-backdrop';
  overlay.onclick = (e)=>{ if(e.target===overlay){ editCardId=null; render(); } };

  const c = DATA.cards.find(x=>x.id===editCardId);
  if(!c){
    editCardId = null;
    return overlay;
  }

  const modal = document.createElement('div');
  modal.className = 'modal-card';

  const title = document.createElement('div');
  title.className = 'modal-title display';
  title.textContent = 'Sửa thẻ';
  modal.appendChild(title);

  if(c.type==='cloze'){
    // Mọi thẻ cùng câu gốc (cùng bộ, cùng chuỗi front trước khi sửa).
    const siblings = DATA.cards.filter(x=>x.type==='cloze' && x.subjectId===c.subjectId && x.front===c.front);
    const siblingIndices = new Set(siblings.map(s=>s.clozeIndex));

    const fCloze = document.createElement('div');
    fCloze.className = 'field';
    fCloze.innerHTML = `<label>Câu văn — bôi đen từ/cụm từ cần ẩn rồi bấm "🕳 Ẩn từ"</label>`;
    modal.appendChild(fCloze);
    const clozeBuilt = buildCardTextarea('editClozeInput', '', {clozeButton:true});
    clozeBuilt.field.value = c.front;
    fCloze.appendChild(clozeBuilt.wrap);

    const hint = document.createElement('p');
    hint.style.cssText = 'color:var(--ink-faint); font-size:12px; margin:8px 2px 0; line-height:1.5;';
    hint.textContent = siblings.length>1
      ? `Câu này đang có ${siblings.length} chỗ trống (mỗi chỗ là 1 thẻ riêng) — sửa ở đây sẽ cập nhật cho cả ${siblings.length} thẻ. Đừng xoá các dấu {{...}} đang dùng; muốn bớt chỗ trống thì xoá thẻ đó (nút ✕) thay vì xoá dấu ở đây.`
      : 'Đừng xoá dấu {{...}} đang đánh dấu chỗ trống; muốn thêm chỗ trống mới thì bôi đen rồi bấm "🕳 Ẩn từ".';
    modal.appendChild(hint);

    const btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex; gap:10px; margin-top:22px;';
    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'save-btn';
    cancelBtn.style.cssText = 'background:var(--bg-elev); color:var(--white); border:1px solid var(--line);';
    cancelBtn.textContent = 'Huỷ';
    cancelBtn.onclick = ()=>{ editCardId=null; render(); };

    const saveBtn = document.createElement('button');
    saveBtn.className = 'save-btn';
    saveBtn.textContent = 'Lưu thay đổi';
    saveBtn.onclick = async ()=>{
      const newText = document.getElementById('editClozeInput').value.trim();
      if(!newText){ toast('Câu văn không được để trống'); return; }
      const newIndices = new Set(clozeIndicesOf(newText));
      // Không cho xoá mất chỗ trống mà thẻ khác đang tham chiếu tới.
      for(const idx of siblingIndices){
        if(!newIndices.has(idx)){
          toast('Bạn đã lỡ xoá 1 chỗ trống đang được dùng làm thẻ — hãy giữ nguyên dấu {{...}} đó, hoặc xoá hẳn thẻ tương ứng trước rồi mới sửa.');
          return;
        }
      }
      siblings.forEach(s=>{ s.front = newText; });
      // Chỗ trống mới được thêm ngay trong lúc sửa → tạo thẻ mới luôn cho tiện.
      let addedCount = 0;
      newIndices.forEach(idx=>{
        if(!siblingIndices.has(idx)){
          DATA.cards.push({id:uid(), subjectId:c.subjectId, type:'cloze', front:newText, back:'', clozeIndex:idx, ease:2.5, interval:0, reps:0, due:Date.now()});
          addedCount++;
        }
      });
      await saveData();
      editCardId = null;
      toast(addedCount>0 ? `Đã lưu · thêm ${addedCount} thẻ mới ✓` : 'Đã lưu thay đổi ✓');
      render();
    };
    btnRow.appendChild(cancelBtn);
    btnRow.appendChild(saveBtn);
    modal.appendChild(btnRow);
  } else {
    const fFront = document.createElement('div');
    fFront.className = 'field';
    fFront.innerHTML = `<label>Mặt trước — Câu hỏi / công thức</label>`;
    modal.appendChild(fFront);
    const frontBuilt = buildCardTextarea('editFrontInput', '');
    frontBuilt.field.value = c.front;
    fFront.appendChild(frontBuilt.wrap);

    const fBack = document.createElement('div');
    fBack.className = 'field';
    fBack.innerHTML = `<label>Mặt sau — Đáp án / giải thích</label>`;
    modal.appendChild(fBack);
    const backBuilt = buildCardTextarea('editBackInput', '');
    backBuilt.field.value = c.back;
    fBack.appendChild(backBuilt.wrap);

    const btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex; gap:10px; margin-top:22px;';
    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'save-btn';
    cancelBtn.style.cssText = 'background:var(--bg-elev); color:var(--white); border:1px solid var(--line);';
    cancelBtn.textContent = 'Huỷ';
    cancelBtn.onclick = ()=>{ editCardId=null; render(); };

    const saveBtn = document.createElement('button');
    saveBtn.className = 'save-btn';
    saveBtn.textContent = 'Lưu thay đổi';
    saveBtn.onclick = async ()=>{
      const front = document.getElementById('editFrontInput').value.trim();
      const back = document.getElementById('editBackInput').value.trim();
      if(!front || !back){ toast('Hãy điền cả hai mặt của thẻ'); return; }
      c.front = front;
      c.back = back;
      await saveData();
      editCardId = null;
      toast('Đã lưu thay đổi ✓');
      render();
    };
    btnRow.appendChild(cancelBtn);
    btnRow.appendChild(saveBtn);
    modal.appendChild(btnRow);
  }

  overlay.appendChild(modal);
  return overlay;
}

/* 08-hen-gio-va-on-tap.js — Modal chọn giờ (dùng cho giờ nhắc nhở) và toàn bộ màn hình Ôn tập (lật thẻ, chấm điểm, hoàn tác)
   (Phần 1323-1589 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

/* ---------------- TIME PICKER MODAL (custom wheel, no native input[type=time]) ---------------- */
function renderTimeModal(){
  const overlay = document.createElement('div');
  overlay.className = 'modal-backdrop';
  overlay.onclick = (e)=>{ if(e.target===overlay){ timeModalOpen=false; render(); } };

  const card = document.createElement('div');
  card.className = 'modal-card';
  card.innerHTML = `<div class="modal-title display">Chọn giờ nhắc</div>`;

  const row = document.createElement('div');
  row.className = 'time-picker-row';

  function buildWheel(count){
    const wheel = document.createElement('div');
    wheel.className = 'time-wheel';
    let html = `<div class="time-wheel-pad"></div>`;
    for(let i=0;i<count;i++) html += `<div class="time-wheel-item" data-v="${i}">${String(i).padStart(2,'0')}</div>`;
    html += `<div class="time-wheel-pad"></div>`;
    wheel.innerHTML = html;
    return wheel;
  }

  const hourWheel = buildWheel(24);
  const minuteWheel = buildWheel(60);
  const sep = document.createElement('div');
  sep.className = 'time-wheel-sep';
  sep.textContent = ':';
  const highlight = document.createElement('div');
  highlight.className = 'time-wheel-highlight';

  row.appendChild(hourWheel);
  row.appendChild(sep);
  row.appendChild(minuteWheel);
  row.appendChild(highlight);
  card.appendChild(row);

  let selHour = timeModalHour;
  let selMinute = timeModalMinute;

  function markSelected(wheel, val){
    wheel.querySelectorAll('.time-wheel-item').forEach(el=>{
      el.classList.toggle('selected', Number(el.dataset.v)===val);
    });
  }

  function setupWheel(wheel, initialVal, onChange){
    const maxIdx = wheel.children.length - 3; // exclude the two padding divs
    let settleTimer = null;
    wheel.addEventListener('scroll', ()=>{
      clearTimeout(settleTimer);
      settleTimer = setTimeout(()=>{
        const idx = Math.max(0, Math.min(maxIdx, Math.round(wheel.scrollTop / TIME_ITEM_H)));
        wheel.scrollTo({ top: idx*TIME_ITEM_H, behavior:'smooth' });
        const val = Number(wheel.children[idx+1].dataset.v);
        markSelected(wheel, val);
        onChange(val);
      }, 120);
    });
    requestAnimationFrame(()=>{
      wheel.scrollTop = initialVal * TIME_ITEM_H;
      markSelected(wheel, initialVal);
    });
  }

  setupWheel(hourWheel, selHour, (v)=>{ selHour = v; });
  setupWheel(minuteWheel, selMinute, (v)=>{ selMinute = v; });

  const btnRow = document.createElement('div');
  btnRow.style.display = 'flex';
  btnRow.style.gap = '10px';
  btnRow.style.marginTop = '22px';

  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'save-btn';
  cancelBtn.style.background = 'var(--bg-elev)';
  cancelBtn.style.color = 'var(--white)';
  cancelBtn.style.border = '1px solid var(--line)';
  cancelBtn.textContent = 'Huỷ';
  cancelBtn.onclick = ()=>{ timeModalOpen=false; render(); };

  const okBtn = document.createElement('button');
  okBtn.className = 'save-btn';
  okBtn.style.background = 'var(--teal)';
  okBtn.textContent = 'Xong';
  okBtn.onclick = async ()=>{
    timeModalHour = selHour;
    timeModalMinute = selMinute;
    timeModalOpen = false;
    render();
    await updatePushTime(selHour, selMinute);
  };

  btnRow.appendChild(cancelBtn);
  btnRow.appendChild(okBtn);
  card.appendChild(btnRow);
  overlay.appendChild(card);

  return overlay;
}

/* ---------------- REVIEW ---------------- */
function startReview(){
  reviewQueue = dueCards(sessionSubjectFilter).sort((a,b)=>a.due-b.due);
  reviewIdx = 0;
  flipped = false;
  reviewHistory = [];
  reviewMenuOpen = false;
  sessionHadMiss = false;
  sessionXpEarned = 0;
  sessionCompletionHandled = false;
  resetAnswerInputState();
  setView('review');
}

// Xoá sạch trạng thái "đang gõ / đang chọn trắc nghiệm" của thẻ hiện tại —
// gọi mỗi khi chuyển sang thẻ khác (tiến hoặc hoàn tác) để thẻ mới luôn
// bắt đầu từ đầu, không dính trạng thái của thẻ trước.
function resetAnswerInputState(){
  typedAnswerValue = '';
  typedAnswerChecked = false;
  typedAnswerCorrect = false;
  writtenAnswerValue = '';
  writtenAnswerChecked = false;
  writtenAnswerCorrect = false;
  quizCurrentCardId = null;
  quizCurrentChoices = [];
  quizSelectedChoice = null;
  quizIsCorrect = false;
  stopQuizCountdown();
}

// Đồng hồ đếm ngược cho chế độ Trắc nghiệm nhanh — chỉ chạy khi bộ thẻ
// của thẻ đang ôn có bật "Đếm ngược" (đặt trong modal Tạo/Đổi bộ thẻ).
// Hết giờ mà chưa chọn đáp án nào thì coi như trả lời sai, tự lật thẻ.
function stopQuizCountdown(){
  if(quizCountdownHandle){ clearInterval(quizCountdownHandle); quizCountdownHandle = null; }
  quizCountdownRemaining = null;
  quizCountdownCardId = null;
}
function startQuizCountdownIfNeeded(card){
  const subj = subjectById(card.subjectId);
  if(!subj || !subj.countdownEnabled){ stopQuizCountdown(); return; }
  if(quizCountdownCardId === card.id) return; // đã chạy cho đúng thẻ này rồi
  stopQuizCountdown();
  quizCountdownCardId = card.id;
  quizCountdownRemaining = subj.countdownSeconds || 15;
  quizCountdownHandle = setInterval(()=>{
    quizCountdownRemaining -= 1;
    if(quizCountdownRemaining <= 0){
      stopQuizCountdown();
      // Hết giờ — coi như chưa trả lời được, tự lật thẻ hiện đáp án đúng.
      quizSelectedChoice = null;
      quizIsCorrect = false;
      flipped = true;
      render();
      return;
    }
    // Chỉ cập nhật đúng con số hiện trên màn hình, không vẽ lại cả trang
    // để khỏi giật giao diện mỗi giây.
    const el = document.getElementById('quizCountdownDisplay');
    if(el){
      el.textContent = '⏱ ' + quizCountdownRemaining + 's';
      el.classList.toggle('low', quizCountdownRemaining <= 5);
    }
  }, 1000);
}

function undoReview(){
  if(reviewHistory.length===0) return;
  const entry = reviewHistory.pop();
  const c = DATA.cards.find(x=>x.id===entry.cardId);
  if(c) Object.assign(c, entry.snapshot);
  // Nếu lượt vừa hoàn tác là "Quên" — lúc chấm đã đẩy thêm 1 bản của thẻ
  // này xuống cuối hàng đợi để học lại trong phiên; gỡ bản đó ra, nếu
  // không hoàn tác xong hàng đợi vẫn còn dư 1 lượt gặp lại thẻ này.
  if(entry.requeued && reviewQueue.length>0 && reviewQueue[reviewQueue.length-1].id===entry.cardId){
    reviewQueue.pop();
  }
  // Hoàn lại XP/lượt ôn vừa cộng — tránh việc chấm rồi hoàn tác lặp lại để "cày" XP khống.
  if(typeof entry.xpBefore === 'number'){
    const xpAwarded = DATA.progress.xp - entry.xpBefore;
    sessionXpEarned = Math.max(0, sessionXpEarned - xpAwarded);
    DATA.progress.xp = entry.xpBefore;
    DATA.progress.totalReviews = entry.reviewsBefore;
  }
  if(entry.reviewLogKey){
    DATA.progress.reviewLog[entry.reviewLogKey] = entry.reviewLogCountBefore;
  }
  reviewIdx = entry.idx;
  flipped = false;
  resetAnswerInputState();
  saveData();
  render();
}

// Sinh 3 phương án nhiễu (khác đáp án đúng) cho chế độ Trắc nghiệm nhanh —
// ưu tiên lấy từ các thẻ khác CÙNG bộ thẻ trước để các lựa chọn hợp lý về
// mặt ngữ nghĩa, thiếu thì lấy thêm từ toàn bộ dữ liệu.
function buildQuizChoices(card){
  const correct = correctAnswerText(card);
  function answerPool(list){
    return list
      .filter(c=>c.id!==card.id)
      .map(c=> correctAnswerText(c))
      .map(s=>(s||'').trim())
      .filter(s=> s && normalizeForCompare(s)!==normalizeForCompare(correct));
  }
  function pickUnique(arr, n, alreadyUsed){
    const seen = new Set(alreadyUsed.map(normalizeForCompare));
    const out = [];
    const shuffled = arr.slice().sort(()=>Math.random()-0.5);
    for(const s of shuffled){
      const key = normalizeForCompare(s);
      if(seen.has(key)) continue;
      seen.add(key); out.push(s);
      if(out.length>=n) break;
    }
    return out;
  }
  const sameSubjectPool = answerPool(DATA.cards.filter(c=>c.subjectId===card.subjectId));
  let distractors = pickUnique(sameSubjectPool, 3, [correct]);
  if(distractors.length < 3){
    distractors = distractors.concat(pickUnique(answerPool(DATA.cards), 3-distractors.length, [correct, ...distractors]));
  }
  const choices = [correct, ...distractors];
  for(let i=choices.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [choices[i],choices[j]]=[choices[j],choices[i]]; }
  return choices;
}

function checkTypedAnswer(){
  const input = document.getElementById('typedAnswerInput');
  typedAnswerValue = input ? input.value : '';
  const card = reviewQueue[reviewIdx];
  const correct = correctAnswerText(card);
  typedAnswerCorrect = !!typedAnswerValue.trim() && normalizeForCompare(typedAnswerValue) === normalizeForCompare(correct);
  typedAnswerChecked = true;
  flipped = true;
  render();
}

// Chế độ "Viết đáp án" — giống "Gõ đáp án" nhưng dùng khung nhiều dòng để
// viết tự do (phù hợp thẻ có đáp án dài), vẫn chấm bằng cách so khớp tự
// động với đáp án đúng (chuẩn hoá dấu/hoa-thường/khoảng trắng thừa) y hệt
// "Gõ đáp án", chỉ khác ô nhập liệu.
function checkWrittenAnswer(){
  const input = document.getElementById('writtenAnswerInput');
  writtenAnswerValue = input ? input.value : '';
  const card = reviewQueue[reviewIdx];
  const correct = correctAnswerText(card);
  writtenAnswerCorrect = !!writtenAnswerValue.trim() && normalizeForCompare(writtenAnswerValue) === normalizeForCompare(correct);
  writtenAnswerChecked = true;
  flipped = true;
  render();
}

function selectQuizChoice(choice){
  const card = reviewQueue[reviewIdx];
  stopQuizCountdown();
  quizSelectedChoice = choice;
  quizIsCorrect = normalizeForCompare(choice) === normalizeForCompare(correctAnswerText(card));
  flipped = true;
  render();
}

// ---- Phím tắt lúc Ôn thẻ (kiểu Anki) ----
// Gắn DUY NHẤT 1 LẦN lúc script chạy (không gắn lại mỗi lần render(), tránh
// chồng listener) — đọc VIEW/flipped/reviewInputMode mới nhất mỗi lần bấm
// phím nhờ closure vì các biến này là `let` cấp module, được gán lại chứ
// không khai báo lại. Chỉ hoạt động khi đang ở màn hình Ôn thẻ (VIEW ===
// 'review'), bỏ qua hoàn toàn khi đang gõ vào 1 ô input/textarea (để không
// phá việc gõ đáp án ở chế độ "Gõ đáp án") — nhờ vậy không cần né riêng
// từng chế độ, cứ đang gõ chữ là im lặng nhường phím cho việc gõ.
//   Space / Enter  → chưa lật thì lật thẻ; đã lật thì chấm "Nhớ" luôn
//                    (giống quy ước Space = Good của Anki, đi nhanh)
//   1 / 2 / 3 / 4  → đã lật: chấm Quên/Khó/Nhớ/Dễ theo đúng thứ tự nút
//                    chưa lật + đang ở chế độ Trắc nghiệm: chọn đáp án 1-4
//   Esc            → đang mở menu ⋮ thì đóng lại
document.addEventListener('keydown', (e)=>{
  if(VIEW !== 'review') return;
  if(reviewMenuOpen){
    if(e.key === 'Escape'){ reviewMenuOpen = false; render(); }
    return;
  }
  const active = document.activeElement;
  const isTyping = active && (active.tagName==='INPUT' || active.tagName==='TEXTAREA');
  if(isTyping) return;

  if(e.key===' ' || e.key==='Spacebar' || e.key==='Enter'){
    e.preventDefault();
    if(!flipped){
      const revealBtn = document.querySelector('.reveal-btn:not(.type-answer-check):not(.write-answer-check)');
      if(revealBtn) revealBtn.click();
    } else {
      const goodBtn = document.querySelector('.grade-btn.grade-good');
      if(goodBtn) goodBtn.click();
    }
    return;
  }
  if(['1','2','3','4'].includes(e.key)){
    if(flipped){
      const classes = ['grade-again','grade-hard','grade-good','grade-easy'];
      const btn = document.querySelector('.grade-btn.' + classes[Number(e.key)-1]);
      if(btn) btn.click();
    } else if(reviewInputMode==='quiz'){
      const choices = document.querySelectorAll('.quiz-choices:not(.answered) .quiz-choice');
      const btn = choices[Number(e.key)-1];
      if(btn) btn.click();
    }
  }
});

function renderReview(){
  const wrap = document.createElement('div');
  wrap.className='review-wrap';

  if(reviewQueue.length===0 || reviewIdx >= reviewQueue.length){
    stopQuizCountdown();
    if(reviewQueue.length>0 && !sessionCompletionHandled){
      sessionCompletionHandled = true;
      if(!sessionHadMiss && reviewQueue.length>=5) unlockBadge('perfect_session');
      saveData();
    }
    const p = DATA.progress;
    const lvl = computeLevel(p.xp);
    wrap.innerHTML = `<div class="review-done">
      <div class="glyph">🎉</div>
      <h2 class="display">Xong hết rồi!</h2>
      <p>Bạn đã ôn hết các thẻ đến hạn. Quay lại vào ngày mai nhé.</p>
      ${reviewQueue.length>0 ? `
      <div class="session-recap">
        <div class="session-recap-item"><span class="srv">+${sessionXpEarned}</span><span class="srl">XP</span></div>
        <div class="session-recap-item"><span class="srv">🔥 ${p.streak}</span><span class="srl">ngày liên tục</span></div>
        <div class="session-recap-item"><span class="srv">Lv.${lvl.level}</span><span class="srl">${lvl.xpIntoLevel}/${lvl.xpForThisLevel} XP</span></div>
      </div>` : ''}
    </div>`;
    const btn = document.createElement('button');
    btn.className='hero-btn'; btn.style.maxWidth='260px'; btn.textContent='Về trang chủ';
    btn.onclick = ()=> setView('home');
    wrap.querySelector('.review-done').appendChild(btn);
    return wrap;
  }

  const card = reviewQueue[reviewIdx];
  const cardType = card.type || 'basic';

  // Counters over the cards still left in this session (from this card on).
  const remaining = reviewQueue.slice(reviewIdx);
  const newCount = remaining.filter(c=>c.reps===0).length;
  const learningCount = remaining.filter(c=>c.reps>0 && c.interval<21).length;
  const masteredCount = remaining.filter(c=>c.interval>=21).length;
  const bucket = card.reps===0 ? 'new' : (card.interval>=21 ? 'mastered' : 'learning');

  const topbar = document.createElement('div');
  topbar.className = 'review-topbar';
  topbar.innerHTML = `
    <button class="review-icon-btn review-back" aria-label="Đóng">←</button>
    <div class="review-counters">
      <span class="rc rc-blue ${bucket==='new'?'active':''}">${newCount}</span>
      <span class="rc rc-red ${bucket==='learning'?'active':''}">${learningCount}</span>
      <span class="rc rc-green ${bucket==='mastered'?'active':''}">${masteredCount}</span>
    </div>
    <div style="display:flex;">
      <button class="review-icon-btn review-edit" aria-label="Sửa thẻ này" title="Sửa thẻ này">✎</button>
      <button class="review-icon-btn review-undo" aria-label="Hoàn tác" ${reviewHistory.length===0?'disabled':''}>↶</button>
      <button class="review-icon-btn review-menu-btn" aria-label="Thêm">⋮</button>
    </div>
  `;
  topbar.querySelector('.review-back').onclick = ()=>{ stopQuizCountdown(); setView('home'); };
  topbar.querySelector('.review-edit').onclick = ()=>{ editCardId = card.id; render(); };
  topbar.querySelector('.review-undo').onclick = ()=> undoReview();
  topbar.querySelector('.review-menu-btn').onclick = (e)=>{ e.stopPropagation(); reviewMenuOpen = !reviewMenuOpen; render(); };
  wrap.appendChild(topbar);

  if(reviewMenuOpen){
    const menu = document.createElement('div');
    menu.className = 'review-menu';
    const modes = [
      {id:'flip', icon:'🔄', label:'Lật thẻ'},
      {id:'type', icon:'⌨️', label:'Gõ đáp án'},
      {id:'write', icon:'📝', label:'Viết đáp án'},
      {id:'quiz', icon:'🧠', label:'Trắc nghiệm'},
    ];
    menu.innerHTML = modes.map(m=>
      `<button class="review-menu-item" data-mode="${m.id}">${m.icon} ${m.label} ${reviewInputMode===m.id?'✓':''}</button>`
    ).join('') + `
      <button class="review-menu-item" id="shuffleReviewBtn">🔀 Xáo trộn thẻ còn lại</button>
      <button class="review-menu-item" id="endReviewBtn">✕ Kết thúc phiên</button>
    `;
    menu.querySelectorAll('[data-mode]').forEach(btn=>{
      btn.onclick = ()=>{
        setReviewInputMode(btn.dataset.mode);
        reviewMenuOpen = false;
        flipped = false;
        resetAnswerInputState();
        render();
      };
    });
    menu.querySelector('#shuffleReviewBtn').onclick = ()=>{
      const head = reviewQueue.slice(0, reviewIdx);
      const tail = reviewQueue.slice(reviewIdx);
      for(let i=tail.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [tail[i],tail[j]]=[tail[j],tail[i]]; }
      reviewQueue = head.concat(tail);
      reviewMenuOpen = false;
      render();
    };
    menu.querySelector('#endReviewBtn').onclick = ()=>{ reviewMenuOpen=false; stopQuizCountdown(); setView('home'); };
    wrap.appendChild(menu);
    // Tapping anywhere outside the menu closes it.
    setTimeout(()=>{
      document.addEventListener('click', function closeOnce(e){
        if(!menu.contains(e.target)){ reviewMenuOpen=false; render(); }
        document.removeEventListener('click', closeOnce);
      }, {once:true});
    }, 0);
  }

  const stage = document.createElement('div');
  stage.className='card-stage';
  const fc = document.createElement('div');
  fc.className='flashcard flashcard-plain';
  const questionHtml = cardType==='cloze' ? clozeDisplayHtml(card.front, card.clozeIndex, false) : escapeHtml(card.front);
  const questionPlain = cardType==='cloze' ? clozeQuestionPlainText(card.front, card.clozeIndex) : card.front;
  const answerHtml = flipped
    ? (cardType==='cloze' ? escapeHtml(clozeAnswerAt(card.front, card.clozeIndex)) : escapeHtml(card.back))
    : '';
  const answerPlain = cardType==='cloze' ? clozeAnswerAt(card.front, card.clozeIndex) : card.back;
  const contentSizeClass = reviewSizeClass(questionPlain);
  const answerSizeClass = flipped ? reviewSizeClass(answerPlain) : '';
  fc.innerHTML = `
    <div class="content ${contentSizeClass}">${questionHtml}</div>
    ${flipped ? `<hr class="answer-divider"><div class="answer ${answerSizeClass}">${answerHtml}</div>` : ''}
  `;
  stage.appendChild(fc);
  wrap.appendChild(stage);

  if(!flipped){
    if(reviewInputMode==='type'){
      const box = document.createElement('div');
      box.className = 'type-answer-box';
      box.innerHTML = `
        <input type="text" id="typedAnswerInput" class="type-answer-input" placeholder="Gõ đáp án của bạn..." autocomplete="off" autocapitalize="off" spellcheck="false">
        <button class="reveal-btn type-answer-check">Kiểm tra</button>
      `;
      box.querySelector('.type-answer-check').onclick = ()=> checkTypedAnswer();
      box.querySelector('#typedAnswerInput').onkeydown = (e)=>{ if(e.key==='Enter') checkTypedAnswer(); };
      wrap.appendChild(box);
      requestAnimationFrame(()=>{ const el = document.getElementById('typedAnswerInput'); if(el) el.focus(); });
    } else if(reviewInputMode==='write'){
      const box = document.createElement('div');
      box.className = 'write-answer-box';
      box.innerHTML = `
        <textarea id="writtenAnswerInput" class="write-answer-textarea" placeholder="Viết nội dung/đáp án của bạn..." autocapitalize="off" spellcheck="false" rows="4"></textarea>
        <button class="reveal-btn write-answer-check">Kiểm tra</button>
      `;
      box.querySelector('.write-answer-check').onclick = ()=> checkWrittenAnswer();
      wrap.appendChild(box);
      requestAnimationFrame(()=>{ const el = document.getElementById('writtenAnswerInput'); if(el) el.focus(); });
    } else if(reviewInputMode==='quiz'){
      if(quizCurrentCardId !== card.id){
        quizCurrentChoices = buildQuizChoices(card);
        quizCurrentCardId = card.id;
        quizSelectedChoice = null;
      }
      if(quizCurrentChoices.length < 2){
        stopQuizCountdown();
        const note = document.createElement('p');
        note.style.cssText = 'text-align:center; color:var(--ink-faint); font-size:12.5px; margin:0 16px 10px;';
        note.textContent = 'Chưa đủ thẻ khác để ra trắc nghiệm — hiện đáp án như bình thường nhé.';
        wrap.appendChild(note);
        const revealBtn = document.createElement('button');
        revealBtn.className = 'reveal-btn';
        revealBtn.textContent = 'Hiện đáp án';
        revealBtn.onclick = ()=>{ flipped = true; render(); };
        wrap.appendChild(revealBtn);
      } else {
        startQuizCountdownIfNeeded(card);
        if(quizCountdownRemaining !== null){
          const cd = document.createElement('div');
          cd.id = 'quizCountdownDisplay';
          cd.className = 'quiz-countdown' + (quizCountdownRemaining<=5 ? ' low' : '');
          cd.textContent = '⏱ ' + quizCountdownRemaining + 's';
          wrap.appendChild(cd);
        }
        const choicesEl = document.createElement('div');
        choicesEl.className = 'quiz-choices';
        quizCurrentChoices.forEach(choice=>{
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'quiz-choice';
          btn.innerHTML = escapeHtml(choice);
          btn.onclick = ()=> selectQuizChoice(choice);
          choicesEl.appendChild(btn);
        });
        wrap.appendChild(choicesEl);
      }
    } else {
      const revealBtn = document.createElement('button');
      revealBtn.className = 'reveal-btn';
      revealBtn.textContent = 'Hiện đáp án';
      revealBtn.onclick = ()=>{ flipped = true; render(); };
      wrap.appendChild(revealBtn);
    }
  } else {
    if(reviewInputMode==='type' && typedAnswerChecked){
      const feedback = document.createElement('div');
      feedback.className = 'type-feedback ' + (typedAnswerCorrect ? 'correct' : 'wrong');
      feedback.textContent = typedAnswerCorrect
        ? '✓ Chính xác!'
        : (typedAnswerValue.trim() ? `✗ Chưa đúng — bạn đã gõ: "${typedAnswerValue.trim()}"` : '✗ Bạn chưa gõ gì cả');
      wrap.insertBefore(feedback, wrap.querySelector('.card-stage').nextSibling);
    } else if(reviewInputMode==='write' && writtenAnswerChecked){
      const feedback = document.createElement('div');
      feedback.className = 'type-feedback ' + (writtenAnswerCorrect ? 'correct' : 'wrong');
      feedback.textContent = writtenAnswerCorrect
        ? '✓ Chính xác!'
        : (writtenAnswerValue.trim() ? `✗ Chưa đúng — bạn đã viết: "${writtenAnswerValue.trim()}"` : '✗ Bạn chưa viết gì cả');
      wrap.insertBefore(feedback, wrap.querySelector('.card-stage').nextSibling);
    } else if(reviewInputMode==='quiz' && quizCurrentChoices.length>=2){
      const choicesEl = document.createElement('div');
      choicesEl.className = 'quiz-choices answered';
      const correct = correctAnswerText(card);
      quizCurrentChoices.forEach(choice=>{
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.disabled = true;
        const isCorrectChoice = normalizeForCompare(choice)===normalizeForCompare(correct);
        const isChosen = choice === quizSelectedChoice;
        btn.className = 'quiz-choice' + (isCorrectChoice ? ' correct' : '') + (isChosen && !isCorrectChoice ? ' wrong' : '');
        btn.innerHTML = escapeHtml(choice) + (isCorrectChoice ? ' ✓' : (isChosen ? ' ✗' : ''));
        choicesEl.appendChild(btn);
      });
      wrap.insertBefore(choicesEl, wrap.querySelector('.card-stage').nextSibling);
      if(quizSelectedChoice === null){
        const timeout = document.createElement('div');
        timeout.className = 'type-feedback wrong';
        timeout.textContent = '⏱ Hết giờ — chưa kịp chọn đáp án';
        wrap.insertBefore(timeout, choicesEl);
      }
    }

    const preview = {
      again: (()=>{ const c={...card}; grade(c,0); return c.interval; })(),
      hard: (()=>{ const c={...card}; grade(c,1); return c.interval; })(),
      good: (()=>{ const c={...card}; grade(c,2); return c.interval; })(),
      easy: (()=>{ const c={...card}; grade(c,3); return c.interval; })(),
    };
    const row = document.createElement('div');
    row.className='grade-row';
    row.innerHTML = `
      <button class="grade-btn grade-again"><span class="label">Quên</span><span class="interval">&lt;10p</span></button>
      <button class="grade-btn grade-hard"><span class="label">Khó</span><span class="interval">${fmtInterval(preview.hard)}</span></button>
      <button class="grade-btn grade-good"><span class="label">Nhớ</span><span class="interval">${fmtInterval(preview.good)}</span></button>
      <button class="grade-btn grade-easy"><span class="label">Dễ</span><span class="interval">${fmtInterval(preview.easy)}</span></button>
    `;
    const qualities = [0,1,2,3];
    row.querySelectorAll('.grade-btn').forEach((btn,i)=>{
      btn.onclick = async ()=>{
        const quality = qualities[i];
        const isAgain = quality === 0;
        const xpBefore = DATA.progress.xp, reviewsBefore = DATA.progress.totalReviews;
        const reviewLogKey = todayKey(), reviewLogCountBefore = DATA.progress.reviewLog[reviewLogKey] || 0;
        reviewHistory.push({cardId: card.id, snapshot: {...card}, idx: reviewIdx, xpBefore, reviewsBefore, reviewLogKey, reviewLogCountBefore, requeued: isAgain});
        grade(card, quality);
        recordXpAndStreak(quality);
        await saveData();
        if(isAgain){
          // Kiểu Anki: thẻ bấm "Quên" học lại NGAY trong phiên này — đẩy
          // xuống cuối hàng đợi để gặp lại sau khi ôn hết các thẻ còn lại,
          // thay vì phải rời màn hình rồi đợi đủ 10 phút (card.due) mới
          // xuất hiện lại ở phiên ôn sau.
          reviewQueue.push(card);
        }
        reviewIdx += 1;
        flipped = false;
        resetAnswerInputState();
        render();
      };
    });
    wrap.appendChild(row);
  }

  return wrap;
}
/* 09-quan-ly-va-thong-ke.js — Tab Thẻ ghi nhớ (danh sách/tìm/sửa/xoá thẻ) và tab Thống kê (XP, streak, huy hiệu)
   (Phần 1590-1751 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

/* ---------------- MANAGE ---------------- */
function renderManage(){
  const wrap = document.createElement('div');
  wrap.style.display='contents';

  const header = document.createElement('header');
  header.className='topbar';
  header.innerHTML = `<h1 class="display">Thẻ ghi nhớ</h1>`;
  wrap.appendChild(header);

  const main = document.createElement('main');

  if(manageFilterSubjectId){
    const s = subjectById(manageFilterSubjectId);
    if(!s){ manageFilterSubjectId = null; }
    else{
      const chip = document.createElement('div');
      chip.style.cssText = 'display:inline-flex; align-items:center; gap:8px; background:var(--bg-elev); border:1px solid var(--line); border-radius:20px; padding:8px 8px 8px 14px; font-size:13px; margin-bottom:14px;';
      chip.innerHTML = `<span>Đang xem: <strong>${escapeHtml(s.name)}</strong></span><button style="background:none;border:none;color:var(--ink-faint);font-size:16px;cursor:pointer;padding:2px 6px;">✕</button>`;
      chip.querySelector('button').onclick = ()=>{ manageFilterSubjectId = null; render(); };
      main.appendChild(chip);
    }
  }

  const search = document.createElement('input');
  search.className='search-box';
  search.placeholder = 'Tìm kiếm thẻ...';
  search.value = manageSearch;
  search.oninput = (e)=>{ manageSearch = e.target.value; renderManageList(list); };
  main.appendChild(search);

  const list = document.createElement('div');
  main.appendChild(list);
  renderManageList(list);

  wrap.appendChild(main);
  return wrap;
}

function renderManageList(list){
  list.innerHTML = '';
  const q = manageSearch.trim().toLowerCase();
  let cards = DATA.cards.slice().sort((a,b)=>a.due-b.due);
  if(manageFilterSubjectId){
    const set = new Set(subtreeIds(manageFilterSubjectId));
    cards = cards.filter(c=>set.has(c.subjectId));
  }
  if(q) cards = cards.filter(c => c.front.toLowerCase().includes(q) || c.back.toLowerCase().includes(q));

  if(cards.length===0){
    list.appendChild(emptyState('🔍', q ? 'Không tìm thấy thẻ nào phù hợp.' : 'Chưa có thẻ nào. Nhấn + để tạo bộ thẻ rồi thêm thẻ đầu tiên.'));
    return;
  }

  cards.forEach(c=>{
    const s = subjectById(c.subjectId);
    const item = document.createElement('div');
    item.className='manage-item';
    const isCloze = c.type==='cloze';
    item.innerHTML = `
      <div class="mi-top">
        <div>
          <span class="subject-dot" style="background:${s?s.color:'#888'};display:inline-block;margin-right:6px;"></span>
          <span style="font-size:11px;color:var(--ink-faint)">${s?escapeHtml(s.name):''}${isCloze ? ' · 🕳 Điền từ' : ''}</span>
          <div class="mi-front">${isCloze ? clozeDisplayHtml(c.front, c.clozeIndex, false) : escapeHtml(c.front)}</div>
          <div class="mi-back">${isCloze ? 'Đáp án: '+escapeHtml(clozeAnswerAt(c.front, c.clozeIndex)) : escapeHtml(c.back)}</div>
        </div>
        <div style="display:flex; flex-direction:column; gap:6px;">
          <button class="mi-edit" aria-label="Sửa thẻ" title="Sửa thẻ">✎</button>
          <button class="mi-del" aria-label="Xoá thẻ" title="Xoá thẻ">✕</button>
        </div>
      </div>
    `;
    item.querySelector('.mi-edit').onclick = ()=>{ editCardId = c.id; render(); };
    item.querySelector('.mi-del').onclick = ()=>{ deleteCardId = c.id; render(); };
    list.appendChild(item);
  });
}

/* ---------------- STATS: biểu đồ dự báo ôn tập ---------------- */
function renderForecastChart(subjectId, items, unit){
  unit = unit || 'thẻ';
  const FORECAST_DAYS = 30;
  const buckets = unit === 'từ' ? forecastVocabByDay(FORECAST_DAYS, items) : forecastDueByDay(FORECAST_DAYS, subjectId, items);
  const max = Math.max(1, ...buckets.map(b=>b.count));
  const next7 = buckets.slice(0,7).reduce((s,b)=>s+b.count,0);
  const next30 = buckets.reduce((s,b)=>s+b.count,0);
  const tKey = todayKey();

  const wrap = document.createElement('div');
  wrap.style.display = 'contents';

  const summary = document.createElement('div');
  summary.className = 'forecast-summary';
  summary.innerHTML = `<b>${next7}</b> ${unit} trong 7 ngày tới · <b>${next30}</b> ${unit} trong 30 ngày tới`;
  wrap.appendChild(summary);

  const chart = document.createElement('div');
  chart.className = 'forecast-chart';
  const bars = document.createElement('div');
  bars.className = 'forecast-bars';

  buckets.forEach(b=>{
    const isToday = dateKey(b.date) === tKey;
    const pct = Math.max(4, Math.round((b.count / max) * 100));
    const col = document.createElement('div');
    col.className = 'forecast-col' + (isToday ? ' today' : '');
    col.title = `${weekdayLabelVi(b.date)} ${b.date.getDate()}/${b.date.getMonth()+1}: ${b.count} ${unit}`;
    col.innerHTML = `
      <div class="forecast-count">${b.count>0 ? b.count : ''}</div>
      <div class="forecast-track"><div class="forecast-bar" style="height:${pct}%"></div></div>
      <div class="forecast-daylabel">${weekdayLabelVi(b.date)}<br>${b.date.getDate()}</div>
    `;
    bars.appendChild(col);
  });

  chart.appendChild(bars);
  wrap.appendChild(chart);
  return wrap;
}

/* ---------------- STATS ---------------- */
function renderStats(){
  const wrap = document.createElement('div');
  wrap.style.display='contents';

  const header = document.createElement('header');
  header.className='topbar';
  header.innerHTML = `<h1 class="display">Thống kê</h1>`;
  const headerActions = document.createElement('div');
  headerActions.style.cssText = 'display:flex; align-items:center; gap:12px;';
  if(AUTH.token) headerActions.appendChild(renderBellButton());
  const gearBtn = document.createElement('button');
  gearBtn.className = 'gear-btn'; gearBtn.setAttribute('aria-label','Cài đặt'); gearBtn.setAttribute('title','Cài đặt');
  gearBtn.textContent = '⚙';
  gearBtn.onclick = ()=>{ settingsPanelOpen = true; settingsPanelFresh = true; render(); };
  headerActions.appendChild(gearBtn);
  header.appendChild(headerActions);
  wrap.appendChild(header);

  const main = document.createElement('main');

  const total = DATA.cards.length;
  const due = dueCards().length;
  const mastered = DATA.cards.filter(c=>c.interval>=21).length;
  const learning = DATA.cards.filter(c=>c.reps>0 && c.interval<21).length;
  const learnedToday = reviewsToday();

  main.appendChild(buildProgressBar());

  const p = DATA.progress;
  const badgeLabel = document.createElement('div');
  badgeLabel.className = 'section-label';
  badgeLabel.style.marginTop = '18px';
  badgeLabel.textContent = `Huy hiệu (${p.badges.length}/${Object.keys(BADGE_DEFS).length}) · 🔥 Kỷ lục ${p.bestStreak} ngày · ❄️ ${p.streakFreezes} lượt đóng băng`;
  main.appendChild(badgeLabel);

  const badgeGrid = document.createElement('div');
  badgeGrid.className = 'badge-grid';
  Object.entries(BADGE_DEFS).forEach(([id, def])=>{
    const unlocked = p.badges.includes(id);
    const item = document.createElement('div');
    item.className = 'badge-item' + (unlocked ? ' unlocked' : '');
    item.innerHTML = `
      <div class="badge-icon">${unlocked ? def.icon : '🔒'}</div>
      <div class="badge-title">${unlocked ? escapeHtml(def.title) : '???'}</div>
      <div class="badge-desc">${escapeHtml(def.desc)}</div>
    `;
    badgeGrid.appendChild(item);
  });
  main.appendChild(badgeGrid);

  const grid = document.createElement('div');
  grid.className='stat-grid';
  grid.innerHTML = `
    <div class="stat-box"><div class="val">${total}</div><div class="lab">Tổng số thẻ</div></div>
    <div class="stat-box"><div class="val">${due}</div><div class="lab">Đến hạn hôm nay</div></div>
    <div class="stat-box"><div class="val">${mastered}</div><div class="lab">Đã thuộc lâu (≥21 ngày)</div></div>
    <div class="stat-box"><div class="val">${learning}</div><div class="lab">Đang học</div></div>
    <div class="stat-box" style="grid-column:1 / -1;"><div class="val">${learnedToday}</div><div class="lab">Thẻ đã học hôm nay</div></div>
  `;
  main.appendChild(grid);

  const forecastLabel = document.createElement('div');
  forecastLabel.className = 'section-label';
  forecastLabel.textContent = 'Dự báo ôn tập';
  main.appendChild(forecastLabel);
  main.appendChild(renderForecastChart());

  const label = document.createElement('div');
  label.className='section-label';
  label.textContent = 'Theo bộ thẻ';
  main.appendChild(label);

  DATA.subjects.forEach(s=>{
    const c = subtreeCardCount(s.id);
    const d = dueCards(s.id).length;
    const pathLabel = subjectPath(s.id).map(x=>x.name).join(' › ');
    const row = document.createElement('div');
    row.className='subject-row';
    row.innerHTML = `
      <span class="subject-dot" style="background:${s.color}"></span>
      <div class="subject-info">
        <div class="subject-name">${escapeHtml(pathLabel)}</div>
        <div class="subject-meta">${c} thẻ</div>
      </div>
      <div class="subject-due ${d===0?'zero':''}" style="cursor:default;">${d>0? d+' đến hạn':'✓'}</div>
      <button class="subject-del" title="Xoá" aria-label="Xoá">🗑</button>
    `;
    row.querySelector('.subject-del').onclick = ()=>{ deleteSubjectId = s.id; render(); };
    main.appendChild(row);
  });

  wrap.appendChild(main);
  return wrap;
}

/* 10-dong-bo-va-dang-nhap.js — Modal chọn giữ dữ liệu máy nào khi đăng nhập bị lệch, phần tài khoản trong Cài đặt, và màn hình Đăng nhập/Đăng ký
   (Phần 1752-2017 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

/* ---------------- SYNC CONFLICT MODAL ---------------- */
function renderSyncChoiceModal(){
  const overlay = document.createElement('div');
  overlay.className = 'modal-backdrop';

  const card = document.createElement('div');
  card.className = 'modal-card';
  card.innerHTML = `
    <div class="modal-title display">Có dữ liệu ở cả 2 nơi</div>
    <p style="color:var(--ink-soft); font-size:14px; line-height:1.6; margin:0 0 4px;">
      Tài khoản này đã có dữ liệu lưu trên máy chủ, còn máy hiện tại cũng đang có dữ liệu
      riêng. Chọn một bên để giữ lại — bên còn lại sẽ bị ghi đè.
    </p>
  `;

  const btnRow = document.createElement('div');
  btnRow.style.display = 'flex';
  btnRow.style.flexDirection = 'column';
  btnRow.style.gap = '10px';
  btnRow.style.marginTop = '20px';

  const useRemote = document.createElement('button');
  useRemote.className = 'save-btn';
  useRemote.style.background = 'var(--teal)';
  useRemote.textContent = 'Dùng dữ liệu trên máy chủ';
  useRemote.onclick = ()=>{
    const remote = pendingSyncChoice;
    pendingSyncChoice = null;
    applyRemoteData(remote);
    toast('Đã dùng dữ liệu từ máy chủ ✓');
    render();
  };

  const useLocal = document.createElement('button');
  useLocal.className = 'save-btn';
  useLocal.style.background = 'var(--bg-elev)';
  useLocal.style.color = 'var(--white)';
  useLocal.style.border = '1px solid var(--line)';
  useLocal.textContent = 'Dùng dữ liệu trên máy này';
  useLocal.onclick = async ()=>{
    pendingSyncChoice = null;
    await pushSync(true, true);
    toast('Đã đẩy dữ liệu máy này lên máy chủ ✓');
    render();
  };

  btnRow.appendChild(useRemote);
  btnRow.appendChild(useLocal);
  card.appendChild(btnRow);
  overlay.appendChild(card);
  return overlay;
}

function renderAccountSection(){
  const wrap = document.createElement('div');

  if(AUTH.token){
    const box = document.createElement('div');
    box.className = 'toggle-row';
    box.style.flexDirection = 'column';
    box.style.alignItems = 'stretch';
    box.style.gap = '10px';

    const statusLabel = { idle:'', syncing:'Đang đồng bộ…', synced:'Đã đồng bộ ✓', error:'Lỗi đồng bộ, thử lại' }[syncStatus] || '';
    const statusColor = syncStatus==='error' ? 'var(--coral)' : (syncStatus==='synced' ? 'var(--teal)' : 'var(--ink-faint)');

    const roleLabel = AUTH.role === 'teacher' ? 'Giáo viên' : 'Học sinh';
    const displayName = AUTH.name ? AUTH.name : AUTH.email;
    const nameLine = document.createElement('div');
    nameLine.style.display = 'flex';
    nameLine.style.alignItems = 'center';
    nameLine.style.gap = '6px';
    nameLine.innerHTML = `<div class="tr-title">${escapeHtml(displayName)} <span class="tr-sub" style="font-weight:600;">· ${roleLabel}</span></div>`;
    const editBtn = document.createElement('button');
    editBtn.textContent = '✎';
    editBtn.title = 'Đổi tên hiển thị';
    editBtn.setAttribute('aria-label', 'Đổi tên hiển thị');
    editBtn.style.background = 'none'; editBtn.style.border = 'none'; editBtn.style.color = 'var(--ink-faint)';
    editBtn.style.fontSize = '14px'; editBtn.style.cursor = 'pointer'; editBtn.style.padding = '2px 4px';
    editBtn.onclick = ()=>{ renameError=''; renameModalOpen = true; render(); };
    nameLine.appendChild(editBtn);

    const textBox = document.createElement('div');
    textBox.appendChild(nameLine);
    const subLine = document.createElement('div');
    subLine.className = 'tr-sub';
    subLine.textContent = AUTH.name ? AUTH.email : '';
    textBox.appendChild(subLine);
    const statusLine = document.createElement('div');
    statusLine.className = 'tr-sub';
    statusLine.style.color = statusColor;
    statusLine.textContent = statusLabel || 'Dữ liệu tự đồng bộ mỗi khi bạn sửa thẻ';
    textBox.appendChild(statusLine);
    const detailLine = document.createElement('div');
    detailLine.className = 'tr-sub';
    detailLine.style.fontSize = '11.5px';
    const okAt = _lastSyncOkAt ? new Date(_lastSyncOkAt) : null;
    const okTxt = okAt ? (okAt.getHours() + ':' + String(okAt.getMinutes()).padStart(2, '0') + ' ' + okAt.getDate() + '/' + (okAt.getMonth()+1)) : 'chưa lần nào';
    detailLine.textContent = 'Máy này có ' + DATA.vocab.length + ' từ · đồng bộ thành công lần cuối: ' + okTxt + (_syncDirty ? ' · có thay đổi chưa đẩy lên' : '') + (_lastSyncError ? ' · lỗi: ' + _lastSyncError : '');
    textBox.appendChild(detailLine);
    box.appendChild(textBox);

    const btnRow = document.createElement('div');
    btnRow.style.display = 'flex'; btnRow.style.gap = '8px';

    const syncBtn = document.createElement('button');
    syncBtn.className = 'save-btn';
    syncBtn.style.background = 'var(--bg-elev)'; syncBtn.style.color = 'var(--white)'; syncBtn.style.border = '1px solid var(--line)';
    syncBtn.style.marginTop = '0'; syncBtn.style.flex = '1'; syncBtn.style.fontSize = '13px'; syncBtn.style.padding = '11px';
    syncBtn.textContent = '⟳ Đồng bộ ngay';
    syncBtn.onclick = manualSync;

    const outBtn = document.createElement('button');
    outBtn.className = 'save-btn';
    outBtn.style.background = 'var(--bg-elev)'; outBtn.style.color = 'var(--coral)'; outBtn.style.border = '1px solid var(--line)';
    outBtn.style.marginTop = '0'; outBtn.style.flex = '1'; outBtn.style.fontSize = '13px'; outBtn.style.padding = '11px';
    outBtn.textContent = 'Đăng xuất';
    outBtn.onclick = ()=> logout(false);

    btnRow.appendChild(syncBtn);
    btnRow.appendChild(outBtn);
    box.appendChild(btnRow);
    wrap.appendChild(box);
    return wrap;
  }

  // Not logged in — just a prompt + button that opens the dedicated login/register screen.
  if(!syncServerReady()){
    const note = document.createElement('div');
    note.className = 'tr-sub';
    note.style.marginBottom = '10px';
    note.textContent = 'Chưa thiết lập máy chủ đồng bộ — xem mục "Tài khoản & đồng bộ" trong HUONG-DAN.md.';
    wrap.appendChild(note);
  }

  const box = document.createElement('div');
  box.className = 'toggle-row';
  box.innerHTML = `
    <div class="tr-text">
      <div class="tr-title">Chưa đăng nhập</div>
      <div class="tr-sub">Đăng nhập để đồng bộ dữ liệu qua nhiều máy và dùng lớp học.</div>
    </div>
  `;
  const openBtn = document.createElement('button');
  openBtn.className = 'save-btn';
  openBtn.style.width = 'auto'; openBtn.style.margin = '0'; openBtn.style.padding = '11px 16px'; openBtn.style.fontSize = '13px'; openBtn.style.flexShrink = '0';
  openBtn.textContent = 'Đăng nhập';
  openBtn.onclick = ()=>{ authMode = 'login'; authError = ''; authModalOpen = true; authModalFresh = true; render(); };
  box.appendChild(openBtn);
  wrap.appendChild(box);

  return wrap;
}

/* ---------------- ĐĂNG NHẬP / ĐĂNG KÝ (cửa sổ riêng) ---------------- */
function renderAuthModal(){
  const overlay = document.createElement('div');
  overlay.className = 'modal-backdrop settings-overlay' + (authModalFresh ? ' animate-in' : '');
  overlay.onclick = (e)=>{ if(e.target===overlay && !authBusy){ authModalOpen=false; render(); } };

  const panel = document.createElement('div');
  panel.className = 'settings-panel' + (authModalFresh ? ' animate-in' : '');

  const isRegister = authMode === 'register';

  const header = document.createElement('header');
  header.className = 'topbar';
  header.innerHTML = `
    <h1 class="display">${isRegister ? 'Tạo tài khoản' : 'Đăng nhập'}</h1>
    <button class="review-close" aria-label="Đóng">✕</button>
  `;
  header.querySelector('.review-close').onclick = ()=>{ if(!authBusy){ authModalOpen=false; render(); } };
  panel.appendChild(header);

  const main = document.createElement('main');

  if(isRegister){
    const fName = document.createElement('div');
    fName.className = 'field';
    fName.innerHTML = `<label>Tên hiển thị</label><input type="text" id="authName" placeholder="Ví dụ: Nguyễn Văn A" autocomplete="name">`;
    main.appendChild(fName);
  }

  const fEmail = document.createElement('div');
  fEmail.className = 'field';
  fEmail.innerHTML = `<label>Email</label><input type="email" id="authEmail" placeholder="ban@vidu.com" autocomplete="username">`;
  main.appendChild(fEmail);

  const fPass = document.createElement('div');
  fPass.className = 'field';
  fPass.innerHTML = `<label>Mật khẩu</label>
    <div class="pw-wrap">
      <input type="password" id="authPassword" placeholder="Ít nhất 6 ký tự" autocomplete="${isRegister?'new-password':'current-password'}">
      <button type="button" class="pw-toggle" aria-label="Hiện mật khẩu">👁</button>
    </div>`;
  main.appendChild(fPass);
  const pwInput = fPass.querySelector('#authPassword');
  const pwToggle = fPass.querySelector('.pw-toggle');
  pwToggle.onclick = ()=>{
    const showing = pwInput.type === 'text';
    pwInput.type = showing ? 'password' : 'text';
    pwToggle.textContent = showing ? '👁' : '🙈';
    pwToggle.setAttribute('aria-label', showing ? 'Hiện mật khẩu' : 'Ẩn mật khẩu');
    pwInput.focus();
  };

  // Role picker — only relevant when creating a new account. Login doesn't
  // need it since the role is already stored on the account.
  if(isRegister){
    const fRole = document.createElement('div');
    fRole.className = 'field';
    fRole.innerHTML = `<label>Bạn là</label>`;
    const roleRow = document.createElement('div');
    roleRow.style.display = 'flex'; roleRow.style.gap = '8px';
    [['student','Học sinh'],['teacher','Giáo viên']].forEach(([val,label])=>{
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = label;
      btn.style.flex = '1';
      btn.style.padding = '11px';
      btn.style.borderRadius = '10px';
      btn.style.fontSize = '14px';
      btn.style.fontWeight = '600';
      btn.style.border = registerRole===val ? '1px solid var(--teal)' : '1px solid var(--line)';
      btn.style.background = registerRole===val ? 'var(--teal)' : 'var(--bg-elev)';
      btn.style.color = registerRole===val ? 'var(--bg)' : 'var(--white)';
      btn.onclick = ()=>{ registerRole = val; render(); };
      roleRow.appendChild(btn);
    });
    fRole.appendChild(roleRow);
    main.appendChild(fRole);
  }

  if(authError){
    const errBox = document.createElement('div');
    errBox.style.color = 'var(--coral)';
    errBox.style.fontSize = '12px';
    errBox.style.margin = '-8px 0 14px';
    errBox.textContent = authError;
    main.appendChild(errBox);
  }

  const submitBtn = document.createElement('button');
  submitBtn.className = 'save-btn';
  submitBtn.disabled = authBusy;
  submitBtn.textContent = authBusy ? 'Đang xử lý…' : (isRegister ? 'Tạo tài khoản' : 'Đăng nhập');
  submitBtn.onclick = ()=>{
    const email = main.querySelector('#authEmail').value.trim();
    const password = main.querySelector('#authPassword').value;
    if(isRegister){
      const name = main.querySelector('#authName').value.trim();
      doRegister(email, password, name, registerRole);
    } else {
      doLogin(email, password);
    }
  };
  main.appendChild(submitBtn);

  const switchLink = document.createElement('button');
  switchLink.className = 'back-link';
  switchLink.style.width = '100%';
  switchLink.style.justifyContent = 'center';
  switchLink.style.padding = '12px 0 4px';
  switchLink.textContent = isRegister ? 'Đã có tài khoản? Đăng nhập' : 'Chưa có tài khoản? Tạo tài khoản mới';
  switchLink.onclick = ()=>{ authMode = isRegister ? 'login' : 'register'; authError=''; render(); };
  main.appendChild(switchLink);

  panel.appendChild(main);
  overlay.appendChild(panel);
  authModalFresh = false;
  return overlay;
}

/* 11-giao-dien-cai-dat.js — Modal chọn giao diện sáng/tối và toàn bộ giao diện tab Cài đặt (nút ⚙)
   (Phần 2018-2182 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

/* ---------------- THEME MODAL ---------------- */
function renderThemeModal(){
  const overlay = document.createElement('div');
  overlay.className = 'modal-backdrop';
  overlay.onclick = (e)=>{ if(e.target===overlay){ themeModalOpen=false; render(); } };

  const card = document.createElement('div');
  card.className = 'modal-card';
  card.innerHTML = `<div class="modal-title display">Giao diện</div>`;

  const list = document.createElement('div');
  list.style.display = 'flex';
  list.style.flexDirection = 'column';
  list.style.gap = '8px';

  const THEME_OPTS = [
    { v:'system', label:'📱 Theo thiết bị' },
    { v:'light',  label:'☀️ Sáng' },
    { v:'dark',   label:'🌙 Tối' }
  ];
  const currentTheme = (DATA.settings && DATA.settings.theme) || 'system';

  THEME_OPTS.forEach(opt=>{
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'theme-opt' + (opt.v===currentTheme ? ' active' : '');
    btn.textContent = opt.label;
    btn.onclick = async ()=>{
      themeModalOpen = false;
      if((DATA.settings.theme || 'system') !== opt.v){
        DATA.settings.theme = opt.v;
        await saveData();
        applyTheme();
      }
      render();
    };
    list.appendChild(btn);
  });

  card.appendChild(list);
  overlay.appendChild(card);
  return overlay;
}

/* ---------------- SETTINGS ---------------- */
function renderSettings(){
  const wrap = document.createElement('div');
  wrap.style.display='contents';

  const header = document.createElement('header');
  header.className='topbar';
  header.innerHTML = `
    <h1 class="display">Cài đặt</h1>
    <button class="review-close" aria-label="Đóng">✕</button>
  `;
  header.querySelector('.review-close').onclick = ()=>{ settingsPanelOpen = false; render(); };
  wrap.appendChild(header);

  const main = document.createElement('main');

  const themeLabel = document.createElement('div');
  themeLabel.className='section-label';
  themeLabel.textContent = 'Giao diện';
  main.appendChild(themeLabel);

  const THEME_LABELS = { system:'📱 Theo thiết bị', light:'☀️ Sáng', dark:'🌙 Tối' };
  const currentTheme = (DATA.settings && DATA.settings.theme) || 'system';

  const themeField = document.createElement('div');
  themeField.className = 'field';
  themeField.style.marginBottom = '20px';
  const themeBtn = document.createElement('button');
  themeBtn.type = 'button';
  themeBtn.className = 'time-value-btn';
  themeBtn.innerHTML = `<span>${THEME_LABELS[currentTheme]}</span><span class="chev">▾</span>`;
  themeBtn.onclick = ()=>{ themeModalOpen = true; render(); };
  themeField.appendChild(themeBtn);
  main.appendChild(themeField);

  const labelAcc = document.createElement('div');
  labelAcc.className='section-label';
  labelAcc.textContent = 'Tài khoản & đồng bộ';
  main.appendChild(labelAcc);
  main.appendChild(renderAccountSection());

  const labelR = document.createElement('div');
  labelR.className='section-label';
  labelR.textContent = 'Nhắc nhở';
  main.appendChild(labelR);

  const pushOn = !!(DATA.settings && DATA.settings.pushEnabled);
  const pushHour = (DATA.settings && DATA.settings.pushHour != null) ? DATA.settings.pushHour : 20;
  const pushMinute = (DATA.settings && DATA.settings.pushMinute != null) ? DATA.settings.pushMinute : 0;
  const pushTimeVal = String(pushHour).padStart(2,'0') + ':' + String(pushMinute).padStart(2,'0');

  const pushRow = document.createElement('div');
  pushRow.className='toggle-row';
  pushRow.innerHTML = `
    <div class="tr-text">
      <div class="tr-title">Nhắc đúng giờ mỗi ngày</div>
      <div class="tr-sub">Gửi thông báo đúng giờ đã chọn, kể cả khi app đang đóng hẳn.</div>
    </div>
    <label class="switch">
      <input type="checkbox" ${pushOn?'checked':''}>
      <span class="track"></span>
    </label>
  `;
  pushRow.querySelector('input').onchange = (e)=> togglePushReminder(e.target.checked);
  main.appendChild(pushRow);

  if(pushOn){
    const timeField = document.createElement('div');
    timeField.className='field';
    timeField.style.marginTop = '-4px';

    const label = document.createElement('label');
    label.textContent = 'Giờ nhắc';
    timeField.appendChild(label);

    const timeBtn = document.createElement('button');
    timeBtn.type = 'button';
    timeBtn.className = 'time-value-btn';
    timeBtn.innerHTML = `<span>${pushTimeVal}</span><span class="chev">▾</span>`;
    timeBtn.onclick = ()=>{
      timeModalHour = pushHour;
      timeModalMinute = pushMinute;
      timeModalOpen = true;
      render();
    };
    timeField.appendChild(timeBtn);
    main.appendChild(timeField);
  }

  const labelVocab = document.createElement('div');
  labelVocab.className='section-label';
  labelVocab.textContent = 'Từ vựng';
  main.appendChild(labelVocab);

  const autoSpeakOn = !!(DATA.settings && DATA.settings.autoSpeakVocab);
  const speakRow = document.createElement('div');
  speakRow.className='toggle-row';
  speakRow.innerHTML = `
    <div class="tr-text">
      <div class="tr-title">🔊 Tự động phát âm khi ôn tập</div>
      <div class="tr-sub">Tự đọc to từ tiếng Anh mỗi khi sang thẻ mới lúc ôn từ vựng.</div>
    </div>
    <label class="switch">
      <input type="checkbox" ${autoSpeakOn?'checked':''}>
      <span class="track"></span>
    </label>
  `;
  speakRow.querySelector('input').onchange = async (e)=>{
    DATA.settings.autoSpeakVocab = e.target.checked;
    await saveData();
  };
  main.appendChild(speakRow);

  const limitOpts = [10,20,30,50,100,100000];
  const curLimit = vocabNewLimit();
  const limitRow = document.createElement('div');
  limitRow.className='toggle-row';
  limitRow.innerHTML = `
    <div class="tr-text">
      <div class="tr-title">🆕 Số từ mới mỗi ngày</div>
      <div class="tr-sub">Từ chưa học được mở dần theo số này, tránh hàng nghìn từ đến hạn cùng lúc.</div>
    </div>
    <select class="vocab-limit-select">
      ${limitOpts.map(n=>`<option value="${n}" ${n===curLimit?'selected':''}>${n>=100000?'Không giới hạn':n}</option>`).join('')}
    </select>
  `;
  limitRow.querySelector('select').onchange = async (e)=>{
    DATA.settings.vocabNewPerDay = Number(e.target.value);
    await saveData();
  };
  main.appendChild(limitRow);

  const batchOpts = [10,20,30,50,100000];
  const curBatch = vocabBatchSize();
  const batchRow = document.createElement('div');
  batchRow.className='toggle-row';
  batchRow.innerHTML = `
    <div class="tr-text">
      <div class="tr-title">💧 Học nhỏ giọt — số từ mỗi lượt</div>
      <div class="tr-sub">Mỗi lượt chỉ học ngẫu nhiên từng này từ đến hạn; học xong được nghỉ rồi học tiếp lượt khác.</div>
    </div>
    <select class="vocab-batch-select">
      ${batchOpts.map(n=>`<option value="${n}" ${n===curBatch?'selected':''}>${n>=100000?'Không giới hạn':n}</option>`).join('')}
    </select>
  `;
  batchRow.querySelector('select').onchange = async (e)=>{
    DATA.settings.vocabBatchSize = Number(e.target.value);
    await saveData();
  };
  main.appendChild(batchRow);

  const revRow = document.createElement('div');
  revRow.className = 'toggle-row';
  const curRev = (DATA.settings && DATA.settings.vocabReverseMode) || 'sometimes';
  revRow.innerHTML = `
    <div class="tr-text">
      <div class="tr-title">🔁 Ôn chiều ngược (nghĩa → từ)</div>
      <div class="tr-sub">Với từ đã ôn thuộc, thỉnh thoảng hiện nghĩa tiếng Việt để bạn gõ lại từ tiếng Anh. Muốn ôn toàn bộ theo kiểu này thì chọn "Nghĩa → Từ" ở menu ⋮ khi ôn.</div>
    </div>
    <select class="vocab-reverse-select">
      <option value="off" ${curRev==='off'?'selected':''}>Tắt</option>
      <option value="sometimes" ${curRev==='sometimes'?'selected':''}>Thỉnh thoảng</option>
      <option value="often" ${curRev==='often'?'selected':''}>Thường xuyên</option>
    </select>
  `;
  revRow.querySelector('select').onchange = async (e)=>{
    DATA.settings.vocabReverseMode = e.target.value;
    await saveData();
  };
  main.appendChild(revRow);

  const goalOpts = [0,10,20,30,50,100,200];
  const curGoal = vocabGoal();
  const goalRow = document.createElement('div');
  goalRow.className = 'toggle-row';
  goalRow.innerHTML = `
    <div class="tr-text">
      <div class="tr-title">🎯 Mục tiêu từ vựng mỗi ngày</div>
      <div class="tr-sub">Số từ khác nhau cần ôn mỗi ngày. Đạt mục tiêu liên tiếp nhiều ngày thì được tính chuỗi.</div>
    </div>
    <select class="vocab-goal-select">
      ${goalOpts.map(n=>`<option value="${n}" ${n===curGoal?'selected':''}>${n===0 ? 'Tắt' : n + ' từ'}</option>`).join('')}
    </select>
  `;
  goalRow.querySelector('select').onchange = async (e)=>{
    DATA.settings.vocabDailyGoal = Number(e.target.value);
    await saveData();
  };
  main.appendChild(goalRow);

  const curCap = vocabReviewCap();
  const capOpts = [0, 50, 100, 150, 200, 300, 400, 500, 700, 1000];
  if(capOpts.indexOf(curCap) < 0){ capOpts.push(curCap); capOpts.sort((a,b)=>a-b); } // giữ nguyên giá trị đang đặt dù không nằm trong danh sách
  const capRow = document.createElement('div');
  capRow.className = 'toggle-row';
  capRow.innerHTML = `
    <div class="tr-text">
      <div class="tr-title">📅 Số từ ôn tối đa mỗi ngày</div>
      <div class="tr-sub">Từ quá hạn vượt mức này được giữ cho các ngày sau (ưu tiên từ dễ quên nhất), để một ngày không bị dồn hàng nghìn từ.</div>
    </div>
    <select class="vocab-cap-select">
      ${capOpts.map(n=>`<option value="${n}" ${n===curCap?'selected':''}>${n===0 ? 'Không giới hạn' : n + ' từ'}</option>`).join('')}
    </select>
  `;
  capRow.querySelector('select').onchange = async (e)=>{
    DATA.settings.vocabReviewCap = Number(e.target.value);
    await saveData();
  };
  main.appendChild(capRow);

  const timerOpts = [0, 5, 10, 15, 20, 30];
  const curTimer = vocabTimerSeconds();
  const timerRow = document.createElement('div');
  timerRow.className = 'toggle-row';
  timerRow.innerHTML = `
    <div class="tr-text">
      <div class="tr-title">⏱️ Đồng hồ đếm ngược khi ôn</div>
      <div class="tr-sub">Chế độ Lật thẻ: mỗi thẻ có từng này giây để thử nhớ lại; hết giờ app tự hiện nghĩa và bảng Quên/Khó/Nhớ/Dễ.</div>
    </div>
    <select class="vocab-timer-select">
      ${timerOpts.map(n=>`<option value="${n}" ${n===curTimer?'selected':''}>${n===0 ? 'Tắt' : n + ' giây'}</option>`).join('')}
    </select>
  `;
  timerRow.querySelector('select').onchange = async (e)=>{
    DATA.settings.vocabTimer = Number(e.target.value);
    await saveData();
  };
  main.appendChild(timerRow);

  const earlyRow = document.createElement('div');
  earlyRow.className = 'toggle-row';
  const curEarly = !!(DATA.settings && DATA.settings.vocabTimerEarly);
  earlyRow.innerHTML = `
    <div class="tr-text">
      <div class="tr-title">🔒 Nút "Hiện nghĩa" trong lúc đếm</div>
      <div class="tr-sub">Khoá = phải đợi hết giờ mới thấy nghĩa (khuyên dùng, tránh bấm lướt qua). Cho bấm sớm = vẫn bấm được trước khi hết giờ.</div>
    </div>
    <select class="vocab-timer-early-select">
      <option value="0" ${!curEarly?'selected':''}>Khoá</option>
      <option value="1" ${curEarly?'selected':''}>Cho bấm sớm</option>
    </select>
  `;
  earlyRow.querySelector('select').onchange = async (e)=>{
    DATA.settings.vocabTimerEarly = e.target.value === '1';
    await saveData();
  };
  main.appendChild(earlyRow);

  const ttsRow = document.createElement('div');
  ttsRow.className = 'toggle-row';
  const curSrc = ttsSource();
  ttsRow.innerHTML = `
    <div class="tr-text">
      <div class="tr-title">🔊 Nguồn phát âm (riêng từng thiết bị)</div>
      <div class="tr-sub">Tự động: ưu tiên phát qua mạng, không có mạng hoặc từ không có trong thư viện thì dùng giọng của máy.</div>
    </div>
    <div style="display:flex; gap:8px; align-items:center;">
      <select class="tts-source-select">
        <option value="auto" ${curSrc==='auto'?'selected':''}>Tự động (mạng → máy)</option>
        <option value="device" ${curSrc==='device'?'selected':''}>Giọng của máy</option>
        <option value="online" ${curSrc==='online'?'selected':''}>Qua mạng</option>
      </select>
      <button class="chip" type="button">Thử</button>
    </div>
  `;
  ttsRow.querySelector('select').onchange = (e)=>{ setTtsSource(e.target.value); toast('Đã đổi nguồn phát âm'); };
  ttsRow.querySelector('button').onclick = ()=>{
    refreshTtsVoices();
    const n = _ttsVoices.filter(v=>/^en([-_]|$)/i.test(v.lang||'')).length;
    speakWord('hello');
    if(ttsSource()!=='device') toast(ttsSource()==='auto' ? 'Đang thử phát qua mạng (không được sẽ dùng giọng máy)' : 'Đang phát qua mạng');
    else setTimeout(()=>toast(n===0 ? 'Máy chưa có giọng tiếng Anh nào' : n + ' giọng tiếng Anh · đang thử: ' + (_ttsLastVoice||'mặc định')), 300);
  };
  main.appendChild(ttsRow);

  const backupRow = document.createElement('div');
  backupRow.className = 'toggle-row';
  backupRow.style.flexWrap = 'wrap';
  backupRow.innerHTML = `
    <div class="tr-text">
      <div class="tr-title">💾 Sao lưu từ vựng</div>
      <div class="tr-sub">Xuất toàn bộ ${DATA.vocab.length} từ ra file để cất giữ, hoặc nhập lại từ file. Nhập chỉ THÊM từ chưa có, không ghi đè từ đang có. JSON giữ cả tiến độ ôn; CSV mở được bằng Excel.</div>
    </div>
    <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:8px;">
      <button class="chip" type="button" data-act="json">Xuất JSON</button>
      <button class="chip" type="button" data-act="csv">Xuất CSV</button>
      <button class="chip" type="button" data-act="import">Nhập từ file…</button>
    </div>
    <input type="file" accept=".json,.csv,.tsv,.txt,application/json,text/csv" style="display:none;">
  `;
  const backupFile = backupRow.querySelector('input[type=file]');
  backupRow.querySelector('[data-act=json]').onclick = ()=> exportVocabJson();
  backupRow.querySelector('[data-act=csv]').onclick = ()=> exportVocabCsv();
  backupRow.querySelector('[data-act=import]').onclick = ()=>{ backupFile.value = ''; backupFile.click(); };
  backupFile.onchange = ()=>{ if(backupFile.files && backupFile.files[0]) importVocabFromFile(backupFile.files[0]); };
  main.appendChild(backupRow);

  const versionTag = document.createElement('div');
  versionTag.className='mono';
  versionTag.style.textAlign = 'center';
  versionTag.style.color = 'var(--ink-faint)';
  versionTag.style.fontSize = '11px';
  versionTag.style.margin = '22px 0 6px';
  versionTag.textContent = `Ôn Tập v${APP_VERSION}`;
  main.appendChild(versionTag);

  wrap.appendChild(main);
  return wrap;
}

/* Slide-over drawer that hosts renderSettings() — opened via the gear icon,
   closed via the ✕, the backdrop, or picking a theme/toggling a switch. */
function renderSettingsPanel(){
  const overlay = document.createElement('div');
  overlay.className = 'modal-backdrop settings-overlay' + (settingsPanelFresh ? ' animate-in' : '');
  overlay.onclick = (e)=>{ if(e.target===overlay){ settingsPanelOpen=false; render(); } };

  const panel = document.createElement('div');
  panel.className = 'settings-panel' + (settingsPanelFresh ? ' animate-in' : '');
  panel.appendChild(renderSettings());

  overlay.appendChild(panel);
  // Any click inside the panel (a toggle, a theme chip...) triggers a full
  // re-render; without this, the panel would replay its intro animation
  // every single time instead of just staying put.
  settingsPanelFresh = false;
  return overlay;
}

/* 12-api-tai-khoan-dong-bo.js — Các hàm gọi máy chủ: xin quyền thông báo, đăng nhập/đăng ký, đồng bộ dữ liệu (đẩy/kéo), đăng xuất, và các hàm API cho lớp học (tạo/tham gia/rời/xoá lớp)
   (Phần 2183-2493 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

/* ---- reminder notifications permission (used by "Nhắc đúng giờ mỗi ngày") ---- */
async function requestReminderPermission(){
  if(!('Notification' in window)) { toast('Trình duyệt này không hỗ trợ thông báo'); return false; }
  let perm = Notification.permission;
  if(perm === 'default') perm = await Notification.requestPermission();
  return perm === 'granted';
}

/* ---- account & cross-device sync (email + password, via Cloudflare Worker + D1) ---- */
function syncServerReady(){ return !SYNC_SERVER_URL.includes('YOUR-SUBDOMAIN'); }
// Joins the base URL with a path safely, even if SYNC_SERVER_URL has a
// trailing slash (avoids accidentally requesting ".../workers.dev//login").
function apiUrl(path){ return SYNC_SERVER_URL.replace(/\/+$/, '') + path; }

function loadAuth(){
  try{
    const raw = localStorage.getItem('srs_auth');
    if(raw) AUTH = JSON.parse(raw);
  }catch(e){ /* ignore */ }
}
function saveAuth(){
  try{ localStorage.setItem('srs_auth', JSON.stringify(AUTH)); }catch(e){ /* ignore */ }
}

async function authRequest(path, body){
  const res = await fetch(apiUrl(path), {
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(()=>({}));
  if(!res.ok) throw new Error(data.error || ('HTTP '+res.status));
  return data;
}

async function doRegister(email, password, name, role){
  if(!syncServerReady()){ authError = 'Chưa thiết lập máy chủ đồng bộ — xem HUONG-DAN.md'; render(); return; }
  if(!email || !password){ authError = 'Nhập đủ email và mật khẩu'; render(); return; }
  if(!name){ authError = 'Nhập tên hiển thị'; render(); return; }
  authBusy = true; authError = ''; render();
  try{
    const res = await authRequest('/register', {email, password, name, role});
    AUTH = {token: res.token, email: res.email, role: res.role, name: res.name, userId: res.userId||null};
    saveAuth();
    authModalOpen = false;
    const roleLabel = res.role === 'teacher' ? 'Giáo viên' : 'Học sinh';
    await afterLogin(' — Tài khoản: ' + roleLabel);
  }catch(e){
    authError = e.message || 'Đăng ký thất bại';
  }
  authBusy = false; render();
}

async function doLogin(email, password){
  if(!syncServerReady()){ authError = 'Chưa thiết lập máy chủ đồng bộ — xem HUONG-DAN.md'; render(); return; }
  if(!email || !password){ authError = 'Nhập đủ email và mật khẩu'; render(); return; }
  authBusy = true; authError = ''; render();
  try{
    const res = await authRequest('/login', {email, password});
    AUTH = {token: res.token, email: res.email, role: res.role, name: res.name, userId: res.userId||null};
    saveAuth();
    authModalOpen = false;
    await afterLogin();
  }catch(e){
    authError = e.message || 'Đăng nhập thất bại';
  }
  authBusy = false; render();
}

// Right after logging in / registering: figure out which copy of the data
// (this device's, or the one already on the server) should win.
async function afterLogin(suffix){
  suffix = suffix || '';
  loadNotifications();
  // Nếu thiết bị này đã bật "nhắc nhở đúng giờ" từ trước (lúc chưa đăng
  // nhập, hoặc đăng nhập tài khoản khác), đăng ký lại ngay để gắn subscription
  // hiện có với userId vừa đăng nhập — nếu không, giáo viên giao bài xong
  // học sinh sẽ không nhận được thông báo đẩy dù app đã có quyền thông báo.
  if(DATA.settings.pushEnabled){
    subscribePush(DATA.settings.pushHour ?? 20, DATA.settings.pushMinute ?? 0).catch(()=>{});
  }
  try{
    const remote = await fetchSync();
    const localHasContent = DATA.cards.length>0 || DATA.subjects.length>0 || DATA.vocab.length>0;
    const remoteHasContent = !!(remote && remote.data);
    if(remoteHasContent && localHasContent){
      // Data exists on both sides — don't silently pick one, ask the person.
      pendingSyncChoice = remote;
    } else if(remoteHasContent){
      applyRemoteData(remote);
      toast('Đăng nhập ✓ — đã tải dữ liệu từ máy chủ' + suffix);
    } else {
      await pushSync(true);
      toast('Đăng nhập ✓ — đã đẩy dữ liệu lên máy chủ' + suffix);
    }
  }catch(e){
    toast('Đăng nhập ✓ nhưng đồng bộ lỗi: ' + (e.message||'') + suffix);
  }
}

async function fetchSync(){
  if(!AUTH.token) return null;
  const res = await fetch(apiUrl('/sync'), { headers:{'Authorization':'Bearer '+AUTH.token} });
  if(res.status===401){ await logout(true); throw new Error('Phiên đăng nhập đã hết hạn, hãy đăng nhập lại'); }
  if(!res.ok) throw new Error('Lỗi tải dữ liệu (HTTP '+res.status+')');
  return await res.json(); // {data, updatedAt}
}

// Khi kéo dữ liệu máy chủ về mà bản trên máy này có từ/thẻ vừa được ôn MỚI HƠN
// (lastReview lớn hơn) thì giữ lại tiến độ ôn của máy này, thay vì để bản cũ
// trên server ghi đè làm "mất" những gì vừa học.
function mergeNewerLocalProgress(parsed){
  let kept = false;
  ['vocab','cards'].forEach(key=>{
    const remoteArr = parsed[key], localArr = DATA[key];
    if(!Array.isArray(remoteArr) || !Array.isArray(localArr)) return;
    const byId = new Map(localArr.map(x=>[x.id, x]));
    remoteArr.forEach(rw=>{
      const lw = byId.get(rw.id);
      if(lw && (lw.lastReview||0) > (rw.lastReview||0)){
        ['ease','interval','reps','due','lastReview','firstSeen'].forEach(k=>{ if(lw[k]!==undefined) rw[k] = lw[k]; });
        kept = true;
      }
    });
  });
  return kept;
}

function applyRemoteData(remote, mergeLocal){
  try{
    const parsed = JSON.parse(remote.data);
    parsed.settings = Object.assign({}, DEFAULT_SETTINGS, parsed.settings || {});
    parsed.updatedAt = remote.updatedAt || Date.now();
    const keptLocal = mergeLocal ? mergeNewerLocalProgress(parsed) : false;
    DATA = parsed;
    normalizeSubjects();
    normalizeProgress();
    normalizeVocab();
    snapshotAll();
    setLastRemoteAt(remote.updatedAt || 0);
    if(keptLocal) saveData(); // có tiến độ máy này mới hơn → đẩy lại lên server
    else idbSet(STORE_KEY, JSON.stringify(DATA)); // write straight to disk, skip re-triggering a push
  }catch(e){ toast('Lỗi khi đọc dữ liệu từ máy chủ'); }
}

/* ---------------- ĐỒNG BỘ AN TOÀN: gộp thay vì ghi đè ---------------- */
// Lỗi cũ: mỗi máy đẩy nguyên bản của mình lên (bản nào "mới" hơn theo đồng hồ thì thắng) và chỉ kéo về lúc
// mở app. Máy tính thêm từ rồi tắt; điện thoại (chưa kéo bản mới) chấm điểm xong đẩy bản cũ đè lên → mở
// lại máy tính thì từ vừa thêm mất. Cách mới: (1) mỗi mục có dấu thời gian sửa riêng, (2) xoá được ghi
// "bia mộ" để không bị hồi sinh, (3) TRƯỚC khi đẩy luôn kéo bản máy chủ về GỘP theo từng mục, (4) kéo
// bản mới cả khi mở lại app/quay lại màn hình, (5) cài đặt gộp theo từng khoá.
const SYNC_LISTS = ['vocab', 'vocabTopics', 'wordFamilies', 'cards', 'subjects'];
const SYNC_SRS_FIELDS = ['ease','interval','reps','due','lastReview','firstSeen','learnStep','relearnInterval','lapses','okStreak','leech'];
const SYNC_TOMBSTONE_DAYS = 180;
let _snap = null;
let _settingsSnap = null;
let _lastRemoteAt = 0;
try{ _lastRemoteAt = Number(localStorage.getItem('sync_remote_at') || 0) || 0; }catch(e){ /* bỏ qua */ }
function setLastRemoteAt(t){ _lastRemoteAt = t || 0; try{ localStorage.setItem('sync_remote_at', String(_lastRemoteAt)); }catch(e){ /* bỏ qua */ } }

// Trạng thái đồng bộ hiển thị cho người dùng + cờ "có thay đổi chưa đẩy lên" (lưu qua các lần mở app).
let _syncDirty = false, _changeSeq = 0, _lastSyncOkAt = 0, _lastSyncError = '';
try{ _syncDirty = localStorage.getItem('sync_dirty') === '1'; _lastSyncOkAt = Number(localStorage.getItem('sync_ok_at') || 0) || 0; }catch(e){ /* bỏ qua */ }
function markSyncDirty(){ _syncDirty = true; _changeSeq++; try{ localStorage.setItem('sync_dirty', '1'); }catch(e){ /* bỏ qua */ } }
function touchSyncOk(){ _lastSyncOkAt = Date.now(); _lastSyncError = ''; try{ localStorage.setItem('sync_ok_at', String(_lastSyncOkAt)); }catch(e){ /* bỏ qua */ } }
function clearSyncDirty(seq){ if(seq === _changeSeq){ _syncDirty = false; try{ localStorage.setItem('sync_dirty', '0'); }catch(e){ /* bỏ qua */ } } }

function syncStamp(x){ return Math.max(x.updatedAt || 0, x.lastReview || 0, x.firstSeen || 0); }

// Chụp lại trạng thái hiện tại làm mốc (sau khi nạp dữ liệu / sau khi gộp) để lần lưu sau biết mục nào đổi.
function snapshotAll(){
  _snap = {};
  SYNC_LISTS.forEach(k=>{
    const m = new Map();
    (DATA[k] || []).forEach(x=>{ if(x && x.id) m.set(x.id, JSON.stringify(x)); });
    _snap[k] = m;
  });
  _settingsSnap = {};
  Object.keys(DATA.settings || {}).forEach(k=>{ _settingsSnap[k] = JSON.stringify(DATA.settings[k]); });
}
// So với mốc: mục mới/sửa → đóng dấu updatedAt; mục biến mất → ghi bia mộ; khoá cài đặt đổi → đóng dấu.
// Gọi mỗi lần lưu, nên mọi chỗ sửa/xoá trong app đều được theo dõi mà không phải sửa từng chỗ.
function trackChanges(){
  if(!_snap) snapshotAll();
  const now = Date.now();
  if(!DATA.tombstones || typeof DATA.tombstones !== 'object') DATA.tombstones = {};
  SYNC_LISTS.forEach(k=>{
    if(!DATA.tombstones[k]) DATA.tombstones[k] = {};
    const arr = DATA[k] || [], snap = _snap[k], tomb = DATA.tombstones[k];
    const present = new Set();
    for(const x of arr){
      if(!x || !x.id) continue;
      present.add(x.id);
      const old = snap.get(x.id);
      const js = JSON.stringify(x);
      if(old === undefined){
        if(!x.updatedAt) x.updatedAt = now;
        delete tomb[x.id];
        snap.set(x.id, JSON.stringify(x));
      } else if(old !== js){
        x.updatedAt = now;
        snap.set(x.id, JSON.stringify(x));
      }
    }
    snap.forEach((js, id)=>{ if(!present.has(id)){ snap.delete(id); tomb[id] = now; } });
    const cutoff = now - SYNC_TOMBSTONE_DAYS * 86400000;
    for(const id in tomb){ if(tomb[id] < cutoff) delete tomb[id]; }
  });
  if(!DATA.settingsAt || typeof DATA.settingsAt !== 'object') DATA.settingsAt = {};
  if(!_settingsSnap) _settingsSnap = {};
  Object.keys(DATA.settings || {}).forEach(k=>{
    const js = JSON.stringify(DATA.settings[k]);
    if(_settingsSnap[k] !== js){ DATA.settingsAt[k] = now; _settingsSnap[k] = js; }
  });
}

function adoptInto(localObj, remoteObj){
  Object.keys(localObj).forEach(k=>{ delete localObj[k]; });
  Object.assign(localObj, remoteObj);
  return localObj;
}
// Gộp 2 danh sách theo id. Mục nào có dấu thời gian mới hơn thắng; mục chỉ có ở 1 bên thì giữ; mục có bia mộ
// mới hơn dấu thời gian của nó thì bị loại. Giữ NGUYÊN đối tượng của máy này (phiên ôn đang dùng chúng).
// Từ/thẻ: dù nội dung bên nào thắng, tiến độ ôn của lần ôn MỚI HƠN vẫn được giữ.
function mergeListById(localArr, remoteArr, tomb, hasSrs){
  const remoteMap = new Map();
  (remoteArr || []).forEach(x=>{ if(x && x.id) remoteMap.set(x.id, x); });
  const out = new Map();
  remoteMap.forEach((r, id)=> out.set(id, r));
  (localArr || []).forEach(l=>{
    if(!l || !l.id) return;
    const r = remoteMap.get(l.id);
    if(!r){ out.set(l.id, l); return; }
    if(syncStamp(l) >= syncStamp(r)){
      if(hasSrs && (r.lastReview || 0) > (l.lastReview || 0)) SYNC_SRS_FIELDS.forEach(f=>{ if(r[f] !== undefined) l[f] = r[f]; else delete l[f]; });
      out.set(l.id, l);
    } else {
      const lc = Object.assign({}, l);
      adoptInto(l, r);
      if(hasSrs && (lc.lastReview || 0) > (r.lastReview || 0)) SYNC_SRS_FIELDS.forEach(f=>{ if(lc[f] !== undefined) l[f] = lc[f]; else delete l[f]; });
      out.set(l.id, l);
    }
  });
  const res = [];
  out.forEach((x, id)=>{ const t = tomb[id]; if(t && t > syncStamp(x)) return; res.push(x); });
  return res;
}
function mergeSettings(local, remote){
  const out = Object.assign({}, DEFAULT_SETTINGS, remote.settings || {});
  const la = local.settingsAt || {}, ra = remote.settingsAt || {};
  const at = Object.assign({}, ra);
  Object.keys(local.settings || {}).forEach(k=>{
    const inRemote = !!remote.settings && (k in remote.settings);
    if(!inRemote || (la[k] || 0) > (ra[k] || 0)) out[k] = local.settings[k];
    if((la[k] || 0) > (at[k] || 0)) at[k] = la[k];
  });
  return { settings: out, settingsAt: at };
}
function mergeProgress(lp, rp){
  lp = lp || {}; rp = rp || {};
  const localWins = (lp.xp || 0) >= (rp.xp || 0);
  const out = JSON.parse(JSON.stringify(localWins ? lp : rp));
  const lo = localWins ? rp : lp;
  ['xp','bestStreak','bossWins','monstersSlain'].forEach(k=>{ if(typeof lo[k] === 'number') out[k] = Math.max(out[k] || 0, lo[k]); });
  ['reviewLog','vocabLog'].forEach(k=>{
    out[k] = out[k] || {};
    const o = lo[k] || {};
    const n = (v)=> (v && typeof v === 'object') ? (v.n || 0) : (v || 0);
    for(const d in o){ if(!(d in out[k]) || n(o[d]) > n(out[k][d])) out[k][d] = o[d]; }
  });
  out.vocabGoalHit = Object.assign({}, lo.vocabGoalHit || {}, out.vocabGoalHit || {});
  if(Array.isArray(lo.badges)) out.badges = Array.from(new Set((out.badges || []).concat(lo.badges)));
  return out;
}
function mergeSyncData(local, remote){
  const out = remote;
  const lt = local.tombstones || {}, rt = remote.tombstones || {};
  const tombs = {};
  SYNC_LISTS.forEach(k=>{
    tombs[k] = Object.assign({}, rt[k] || {});
    const l = lt[k] || {};
    for(const id in l){ if(!(tombs[k][id] >= l[id])) tombs[k][id] = l[id]; }
  });
  SYNC_LISTS.forEach(k=>{ out[k] = mergeListById(local[k], remote[k], tombs[k], k === 'vocab' || k === 'cards'); });
  out.tombstones = tombs;
  const ms = mergeSettings(local, remote);
  out.settings = ms.settings;
  out.settingsAt = ms.settingsAt;
  out.progress = mergeProgress(local.progress, remote.progress);
  return out;
}

// Gộp bản trên máy chủ vào dữ liệu của máy này. Trả về true nếu kết quả có gì mà máy chủ chưa có (cần đẩy lên).
async function mergeRemoteIntoLocal(remote){
  const parsed = JSON.parse(remote.data);
  SYNC_LISTS.forEach(k=>{ if(!Array.isArray(parsed[k])) parsed[k] = []; });
  trackChanges(); // đóng dấu những thay đổi chưa kịp lưu ở máy này trước khi so
  const merged = mergeSyncData(DATA, parsed);
  const changed = JSON.stringify(merged) !== remote.data;
  DATA = merged;
  DATA.settings = Object.assign({}, DEFAULT_SETTINGS, DATA.settings || {});
  normalizeSubjects();
  normalizeProgress();
  normalizeVocab();
  snapshotAll();
  setLastRemoteAt(remote.updatedAt || 0);
  DATA.updatedAt = changed ? Math.max(Date.now(), (remote.updatedAt || 0) + 1) : (remote.updatedAt || DATA.updatedAt || 0);
  try{ await idbSet(STORE_KEY, JSON.stringify(DATA)); }catch(e){ console.error('save failed', e); }
  return changed;
}

// Kéo bản mới từ máy chủ về (nếu có) và gộp. Không chạy giữa lúc đang ôn/học bài để không làm rối phiên đang chạy.
let _lastPullAt = 0;
async function syncPullMerge(force){
  if(!AUTH.token || !syncServerReady()) return;
  if(!force && (VIEW === 'vocab-review' || VIEW === 'vocab-lesson' || VIEW === 'review')) return;
  if(!force && Date.now() - _lastPullAt < 15000) return;
  _lastPullAt = Date.now();
  try{
    const remote = await fetchSync();
    if(remote && remote.data && remote.updatedAt !== _lastRemoteAt){
      const changed = await mergeRemoteIntoLocal(remote);
      syncStatus = 'synced';
      touchSyncOk();
      renderUnlessTyping();
      if(changed || _syncDirty) schedulePush();
    } else if(remote && remote.data){
      touchSyncOk();
    }
  }catch(e){ /* mất mạng / máy chủ lỗi — lần sau thử lại */ }
}
document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState === 'visible') syncPullMerge(); });
window.addEventListener('online', ()=>{ syncPullMerge(); schedulePush(); });
setInterval(()=>{ if(document.visibilityState === 'visible') syncPullMerge(); }, 5 * 60 * 1000);

let _pushDebounce = null;
function schedulePush(){
  if(!AUTH.token || !syncServerReady()) return;
  clearTimeout(_pushDebounce);
  _pushDebounce = setTimeout(()=> pushSync(false), 1500);
}

// Đẩy dữ liệu lên máy chủ — luôn KÉO bản máy chủ về GỘP trước (trừ khi overwrite=true, ví dụ người dùng
// chủ động chọn "Dùng dữ liệu trên máy này"), để không bao giờ ghi đè thay đổi từ thiết bị khác.
async function pushSync(force, overwrite){
  if(!AUTH.token || !syncServerReady()) return;
  syncStatus = 'syncing';
  const seq0 = _changeSeq;
  try{
    trackChanges();
    let pulledNew = false;
    for(let attempt = 0; attempt < 3; attempt++){
      if(!overwrite){
        const remote = await fetchSync();
        if(remote && remote.data && remote.updatedAt !== _lastRemoteAt){ await mergeRemoteIntoLocal(remote); pulledNew = true; }
      }
      const res = await fetch(apiUrl('/sync'), {
        method:'POST',
        headers:{'Content-Type':'application/json','Authorization':'Bearer '+AUTH.token},
        body: JSON.stringify({ data: JSON.stringify(DATA), updatedAt: DATA.updatedAt || Date.now(), force: attempt > 0 || !!force })
      });
      if(res.status===401){ syncStatus='error'; await logout(true); return; }
      const body = await res.json().catch(()=>({}));
      if(body.conflict && attempt < 2) continue; // thiết bị khác vừa đẩy xen vào → kéo về gộp lại rồi đẩy lần nữa
      if(body.ok){ syncStatus = 'synced'; setLastRemoteAt(body.updatedAt || DATA.updatedAt || 0); touchSyncOk(); clearSyncDirty(seq0); }
      else { syncStatus = 'error'; _lastSyncError = body.error || body.message || ('máy chủ từ chối (HTTP ' + res.status + ')'); }
      break;
    }
    if(pulledNew) renderUnlessTyping();
  }catch(e){ syncStatus = 'error'; _lastSyncError = (e && e.message) ? e.message : 'không kết nối được máy chủ'; }
}

async function manualSync(){
  if(!AUTH.token) return;
  if(!syncServerReady()){ toast('Chưa thiết lập máy chủ đồng bộ — xem HUONG-DAN.md'); return; }
  syncStatus = 'syncing'; render();
  try{
    await pushSync(true);
    toast(syncStatus === 'error' ? 'Đồng bộ chưa thành công: ' + (_lastSyncError || 'kiểm tra mạng rồi thử lại') : 'Đã đồng bộ ✓ · máy này có ' + DATA.vocab.length + ' từ');
  }catch(e){
    toast('Lỗi đồng bộ: ' + (e.message||''));
  }
  render();
}

// Chạy 1 lần khi mở app (nếu đã đăng nhập): kéo bản mới về GỘP với dữ liệu máy này — không thay thế —
// rồi đẩy lên phần máy này có mà máy chủ chưa có.
async function silentInitialSync(){
  if(!AUTH.token || !syncServerReady()) return;
  try{
    const remote = await fetchSync();
    if(remote && remote.data && remote.updatedAt !== _lastRemoteAt){
      const changed = await mergeRemoteIntoLocal(remote);
      syncStatus = 'synced';
      touchSyncOk();
      renderUnlessTyping();
      if(changed || _syncDirty) schedulePush();
    } else if(_syncDirty){
      schedulePush(); // có thay đổi ở máy này chưa đẩy lên (kể cả từ lần mở trước)
    } else if(remote && remote.data){
      touchSyncOk();
    }
  }catch(e){ /* offline or server down — just skip, next save will retry */ }
}

async function logout(silent){
  AUTH = {token:null, email:null, role:null, name:null, userId:null};
  saveAuth();
  syncStatus = 'idle';
  clearTimeout(_pushDebounce);
  CLASSROOMS = [];
  classroomsLoaded = false;
  classroomError = '';
  expandedClassroomId = null;
  classroomMembersView = null;
  classroomConfirm = null;
  testManagerClassroom = null;
  TESTS = [];
  testEditorOpen = null;
  questionEditorOpen = null;
  testConfirm = null;
  testSubmissionsOpen = null;
  TEST_SUBMISSIONS = [];
  submissionDetailOpen = null;
  essayGradeOpen = null;
  studentTestListClassroom = null;
  studentTests = [];
  studentTestDetailOpen = null;
  testReviewOpen = false;
  NOTIFICATIONS = [];
  notificationsUnreadCount = 0;
  notificationsPanelOpen = false;
  notificationsLoadedOnce = false;
  takeTestOpen = null;
  takeTestAnswers = {};
  const staleConfirm = document.getElementById('submitConfirmOverlay');
  if(staleConfirm) staleConfirm.remove();
  if(!silent){ toast('Đã đăng xuất'); render(); }
}

/* ---- classrooms (teacher creates a class, students join with a short code) ---- */
function ensureClassroomsLoaded(){
  if(!AUTH.token || classroomsLoaded || classroomsLoading) return;
  classroomsLoading = true;
  fetchClassrooms()
    .then(list=>{ CLASSROOMS = list; })
    .catch(e=>{ classroomError = e.message || 'Lỗi tải danh sách lớp'; })
    .finally(()=>{ classroomsLoading = false; classroomsLoaded = true; render(); });
}

async function fetchClassrooms(){
  const res = await fetch(apiUrl('/classrooms'), { headers:{'Authorization':'Bearer '+AUTH.token} });
  if(res.status===401){ await logout(true); throw new Error('Phiên đăng nhập đã hết hạn, hãy đăng nhập lại'); }
  const body = await res.json().catch(()=>({}));
  if(!res.ok) throw new Error(body.error || ('HTTP '+res.status));
  return body.classrooms || [];
}

async function createClassroom(name){
  name = (name||'').trim();
  if(!name){ classroomError = 'Nhập tên lớp học'; render(); return; }
  classroomBusy = true; classroomError = ''; render();
  try{
    const res = await authorizedRequest('/classrooms', { name });
    CLASSROOMS = [{ id: res.id, code: res.code, name: res.name, members: [] }, ...CLASSROOMS];
    toast('Đã tạo lớp "' + name + '" ✓');
  }catch(e){
    classroomError = e.message || 'Tạo lớp thất bại';
  }
  classroomBusy = false; render();
}

async function joinClassroom(code){
  code = (code||'').trim();
  if(!code){ classroomError = 'Nhập mã lớp'; render(); return; }
  classroomBusy = true; classroomError = ''; render();
  try{
    const res = await authorizedRequest('/classrooms/join', { code });
    if(!CLASSROOMS.some(c=>c.id===res.id)){
      CLASSROOMS = [{ id: res.id, name: res.name, teacherEmail: res.teacherEmail }, ...CLASSROOMS];
    }
    toast('Đã vào lớp "' + res.name + '" ✓');
  }catch(e){
    classroomError = e.message || 'Vào lớp thất bại';
  }
  classroomBusy = false; render();
}

async function leaveClassroom(id){
  classroomBusy = true; render();
  try{
    await authorizedRequest('/classrooms/leave', { classroomId: id });
    CLASSROOMS = CLASSROOMS.filter(c=>c.id!==id);
    toast('Đã rời lớp');
  }catch(e){
    toast('Lỗi: ' + (e.message||''));
  }
  classroomBusy = false; render();
}

async function deleteClassroom(id){
  classroomBusy = true; render();
  try{
    await authorizedRequest('/classrooms/delete', { classroomId: id });
    CLASSROOMS = CLASSROOMS.filter(c=>c.id!==id);
    if(expandedClassroomId===id) expandedClassroomId = null;
    toast('Đã xoá lớp');
  }catch(e){
    toast('Lỗi: ' + (e.message||''));
  }
  classroomBusy = false; render();
}

// Like authRequest, but for endpoints that need the login token.
async function authorizedRequest(path, body){
  const res = await fetch(apiUrl(path), {
    method:'POST',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+AUTH.token},
    body: JSON.stringify(body)
  });
  if(res.status===401){ await logout(true); throw new Error('Phiên đăng nhập đã hết hạn, hãy đăng nhập lại'); }
  const data = await res.json().catch(()=>({}));
  if(!res.ok) throw new Error(data.error || ('HTTP '+res.status));
  return data;
}

function copyClassCode(code){
  const done = ()=> toast('Đã sao chép mã lớp "' + code + '" ✓');
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(code).then(done).catch(()=> toast('Mã lớp: ' + code));
  } else {
    toast('Mã lớp: ' + code);
  }
}

/* 13-lop-hoc.js — Tab Lớp học: danh sách lớp (giáo viên/học sinh), modal danh sách học sinh trong lớp, đổi tên hiển thị, modal xác nhận xoá/rời lớp
   (Phần 2494-2896 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

/* ---------------- LỚP HỌC (tab riêng, không nằm trong Cài đặt) ---------------- */
function renderClassroomView(){
  if(AUTH.token && questionEditorOpen) return renderQuestionEditor();
  if(AUTH.token && essayGradeOpen) return renderEssayGrade();
  if(AUTH.token && submissionDetailOpen) return renderSubmissionDetail();
  if(AUTH.token && testSubmissionsOpen) return renderTestSubmissions();
  if(AUTH.token && testEditorOpen) return renderTestEditor();
  if(AUTH.token && testManagerClassroom) return renderTestManager();
  if(AUTH.token && takeTestOpen) return renderTakeTest();
  if(AUTH.token && studentTestDetailOpen && testReviewOpen) return renderTestReview();
  if(AUTH.token && studentTestDetailOpen) return renderStudentTestDetail();
  if(AUTH.token && studentTestListClassroom) return renderStudentTestList();

  const wrap = document.createElement('div');
  wrap.style.display = 'contents';

  const header = document.createElement('header');
  header.className = 'topbar';
  header.innerHTML = `<h1 class="display">Lớp học</h1>`;
  const headerActions = document.createElement('div');
  headerActions.style.cssText = 'display:flex; align-items:center; gap:12px;';
  if(AUTH.token) headerActions.appendChild(renderBellButton());
  const gearBtn = document.createElement('button');
  gearBtn.className = 'gear-btn'; gearBtn.setAttribute('aria-label','Cài đặt'); gearBtn.setAttribute('title','Cài đặt');
  gearBtn.textContent = '⚙';
  gearBtn.onclick = ()=>{ settingsPanelOpen = true; settingsPanelFresh = true; render(); };
  headerActions.appendChild(gearBtn);
  header.appendChild(headerActions);
  wrap.appendChild(header);

  const main = document.createElement('main');

  if(!AUTH.token){
    const empty = document.createElement('div');
    empty.style.textAlign = 'center';
    empty.style.padding = '48px 12px 12px';
    empty.innerHTML = `
      <div style="font-size:40px; margin-bottom:14px;">🏫</div>
      <div class="display" style="font-size:18px; font-weight:700; margin-bottom:8px;">Chưa đăng nhập</div>
      <div class="tr-sub" style="margin-bottom:20px;">Đăng nhập để tạo hoặc vào lớp học, và soạn bài kiểm tra.</div>
    `;
    const loginBtn = document.createElement('button');
    loginBtn.className = 'save-btn';
    loginBtn.style.maxWidth = '240px';
    loginBtn.style.marginLeft = 'auto';
    loginBtn.style.marginRight = 'auto';
    loginBtn.textContent = 'Đăng nhập / Đăng ký';
    loginBtn.onclick = ()=>{ authMode='login'; authError=''; authModalOpen=true; authModalFresh=true; render(); };
    empty.appendChild(loginBtn);
    main.appendChild(empty);
  } else {
    ensureClassroomsLoaded();
    main.appendChild(renderClassroomsSection());
  }

  wrap.appendChild(main);
  return wrap;
}

function renderClassroomsSection(){
  const wrap = document.createElement('div');

  if(classroomError){
    const errBox = document.createElement('div');
    errBox.style.color = 'var(--coral)';
    errBox.style.fontSize = '12px';
    errBox.style.margin = '0 0 10px';
    errBox.textContent = classroomError;
    wrap.appendChild(errBox);
  }

  if(AUTH.role === 'teacher'){
    // --- create-classroom mini form ---
    const formRow = document.createElement('div');
    formRow.style.display = 'flex';
    formRow.style.gap = '8px';
    formRow.style.marginBottom = '16px';

    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = 'Tên lớp, ví dụ: Lớp 10A1';
    input.style.flex = '1';
    input.style.background = 'var(--bg-elev)';
    input.style.border = '1px solid var(--line)';
    input.style.color = 'var(--white)';
    input.style.borderRadius = '10px';
    input.style.padding = '11px 12px';
    input.style.fontSize = '14px';
    input.onkeydown = (e)=>{ if(e.key==='Enter'){ createClassroom(input.value); } };

    const btn = document.createElement('button');
    btn.className = 'save-btn';
    btn.style.width = 'auto'; btn.style.margin = '0'; btn.style.padding = '11px 16px'; btn.style.fontSize = '14px';
    btn.textContent = classroomBusy ? '…' : '+ Tạo lớp';
    btn.disabled = classroomBusy;
    btn.onclick = ()=> createClassroom(input.value);

    formRow.appendChild(input);
    formRow.appendChild(btn);
    wrap.appendChild(formRow);

    if(classroomsLoading && !classroomsLoaded){
      const loading = document.createElement('div');
      loading.className = 'tr-sub';
      loading.textContent = 'Đang tải danh sách lớp…';
      wrap.appendChild(loading);
    } else if(CLASSROOMS.length === 0){
      const empty = document.createElement('div');
      empty.className = 'tr-sub';
      empty.textContent = 'Chưa có lớp nào — tạo lớp rồi gửi mã cho học sinh.';
      wrap.appendChild(empty);
    }

    const grid = document.createElement('div');
    grid.className = 'classroom-grid';

    CLASSROOMS.forEach((c,i)=>{
      const color = COLORS[i % COLORS.length];
      const card = document.createElement('div');
      card.className = 'classroom-card';
      card.onclick = ()=> openTestManager(c.id, c.name);

      const banner = document.createElement('div');
      banner.className = 'classroom-banner';
      banner.style.background = `linear-gradient(135deg, ${color}, ${color}99)`;
      const delBtn = document.createElement('button');
      delBtn.className = 'cb-del';
      delBtn.textContent = '🗑'; delBtn.title = 'Xoá lớp'; delBtn.setAttribute('aria-label','Xoá lớp');
      delBtn.onclick = (e)=>{ e.stopPropagation(); classroomConfirm = {type:'delete', id:c.id, name:c.name}; render(); };
      banner.appendChild(document.createElement('span'));
      banner.appendChild(delBtn);
      card.appendChild(banner);

      const body = document.createElement('div');
      body.className = 'classroom-body';

      const nameEl = document.createElement('div');
      nameEl.className = 'classroom-name';
      nameEl.textContent = c.name;
      body.appendChild(nameEl);

      const chipRow = document.createElement('div');
      chipRow.className = 'classroom-chip-row';

      const codeChip = document.createElement('button');
      codeChip.className = 'classroom-chip mono';
      codeChip.title = 'Chạm để sao chép mã lớp';
      codeChip.textContent = c.code;
      codeChip.onclick = (e)=>{ e.stopPropagation(); copyClassCode(c.code); };

      const membersChip = document.createElement('button');
      membersChip.className = 'classroom-chip';
      membersChip.textContent = '👥 ' + c.members.length;
      membersChip.onclick = (e)=>{ e.stopPropagation(); classroomMembersView = c; render(); };

      chipRow.appendChild(codeChip);
      chipRow.appendChild(membersChip);
      body.appendChild(chipRow);

      card.appendChild(body);
      grid.appendChild(card);
    });

    wrap.appendChild(grid);
  } else {
    // --- student: join-by-code form ---
    const formRow = document.createElement('div');
    formRow.style.display = 'flex';
    formRow.style.gap = '8px';
    formRow.style.marginBottom = '16px';

    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = 'Nhập mã lớp';
    input.style.flex = '1';
    input.style.background = 'var(--bg-elev)';
    input.style.border = '1px solid var(--line)';
    input.style.color = 'var(--white)';
    input.style.borderRadius = '10px';
    input.style.padding = '11px 12px';
    input.style.fontSize = '14px';
    input.style.textTransform = 'uppercase';
    input.onkeydown = (e)=>{ if(e.key==='Enter'){ joinClassroom(input.value); } };

    const btn = document.createElement('button');
    btn.className = 'save-btn';
    btn.style.width = 'auto'; btn.style.margin = '0'; btn.style.padding = '11px 16px'; btn.style.fontSize = '14px';
    btn.textContent = classroomBusy ? '…' : 'Vào lớp';
    btn.disabled = classroomBusy;
    btn.onclick = ()=> joinClassroom(input.value);

    formRow.appendChild(input);
    formRow.appendChild(btn);
    wrap.appendChild(formRow);

    if(classroomsLoading && !classroomsLoaded){
      const loading = document.createElement('div');
      loading.className = 'tr-sub';
      loading.textContent = 'Đang tải danh sách lớp…';
      wrap.appendChild(loading);
    } else if(CLASSROOMS.length === 0){
      const empty = document.createElement('div');
      empty.className = 'tr-sub';
      empty.textContent = 'Chưa vào lớp nào — nhập mã lớp giáo viên gửi cho bạn.';
      wrap.appendChild(empty);
    }

    const grid = document.createElement('div');
    grid.className = 'classroom-grid';

    CLASSROOMS.forEach((c,i)=>{
      const color = COLORS[i % COLORS.length];
      const card = document.createElement('div');
      card.className = 'classroom-card';
      card.onclick = ()=> openStudentTestList(c);

      const banner = document.createElement('div');
      banner.className = 'classroom-banner';
      banner.style.background = `linear-gradient(135deg, ${color}, ${color}99)`;
      const leaveBtn = document.createElement('button');
      leaveBtn.className = 'cb-del';
      leaveBtn.textContent = '🗑'; leaveBtn.title = 'Rời lớp'; leaveBtn.setAttribute('aria-label','Rời lớp');
      leaveBtn.onclick = (e)=>{ e.stopPropagation(); classroomConfirm = {type:'leave', id:c.id, name:c.name}; render(); };
      banner.appendChild(document.createElement('span'));
      banner.appendChild(leaveBtn);
      card.appendChild(banner);

      const body = document.createElement('div');
      body.className = 'classroom-body';
      const nameEl = document.createElement('div');
      nameEl.className = 'classroom-name';
      nameEl.textContent = c.name;
      body.appendChild(nameEl);
      const chipRow = document.createElement('div');
      chipRow.className = 'classroom-chip-row';
      chipRow.innerHTML = `<span class="classroom-chip" style="cursor:default;">👤 ${escapeHtml(personLabel({name:c.teacherName, email:c.teacherEmail}))}</span>`;
      body.appendChild(chipRow);
      card.appendChild(body);
      grid.appendChild(card);
    });

    wrap.appendChild(grid);
  }

  return wrap;
}

function renderClassroomMembersModal(){
  const c = classroomMembersView;
  const overlay = document.createElement('div');
  overlay.className = 'modal-backdrop';
  overlay.onclick = (e)=>{ if(e.target===overlay){ classroomMembersView=null; render(); } };

  const card = document.createElement('div');
  card.className = 'modal-card';
  card.innerHTML = `<div class="modal-title display">Học sinh — ${escapeHtml(c.name)}</div>`;

  if(c.members.length === 0){
    const empty = document.createElement('div');
    empty.className = 'tr-sub';
    empty.textContent = 'Chưa có học sinh nào vào lớp.';
    card.appendChild(empty);
  } else {
    const list = document.createElement('div');
    list.style.maxHeight = '50vh';
    list.style.overflowY = 'auto';
    list.innerHTML = c.members.map(m=>
      `<div class="tr-sub" style="padding:8px 0; border-bottom:1px solid var(--line);">${escapeHtml(personLabel(m))}</div>`
    ).join('');
    card.appendChild(list);
  }

  const closeBtn = document.createElement('button');
  closeBtn.className = 'save-btn';
  closeBtn.style.marginTop = '18px';
  closeBtn.textContent = 'Đóng';
  closeBtn.onclick = ()=>{ classroomMembersView=null; render(); };
  card.appendChild(closeBtn);

  overlay.appendChild(card);
  return overlay;
}

async function updateDisplayName(newName){
  newName = (newName||'').trim();
  if(!newName){ renameError = 'Nhập tên hiển thị'; render(); return; }
  renameBusy = true; renameError = ''; render();
  try{
    const res = await authorizedRequest('/account/name', { name: newName });
    AUTH.name = res.name;
    saveAuth();
    renameModalOpen = false;
    toast('Đã đổi tên hiển thị ✓');
  }catch(e){
    renameError = e.message || 'Đổi tên thất bại';
  }
  renameBusy = false; render();
}

function renderRenameModal(){
  const overlay = document.createElement('div');
  overlay.className = 'modal-backdrop';
  overlay.onclick = (e)=>{ if(e.target===overlay && !renameBusy){ renameModalOpen=false; render(); } };

  const card = document.createElement('div');
  card.className = 'modal-card';
  card.innerHTML = `<div class="modal-title display">Đổi tên hiển thị</div>`;

  const field = document.createElement('div');
  field.className = 'field';
  field.style.marginTop = '14px';
  field.innerHTML = `<input type="text" id="renameInput" placeholder="Tên hiển thị" value="${escapeHtml(AUTH.name||'')}">`;
  card.appendChild(field);
  const input = field.querySelector('#renameInput');
  input.onkeydown = (e)=>{ if(e.key==='Enter') updateDisplayName(input.value); };

  if(renameError){
    const errBox = document.createElement('div');
    errBox.style.color = 'var(--coral)';
    errBox.style.fontSize = '12px';
    errBox.style.margin = '-8px 0 4px';
    errBox.textContent = renameError;
    card.appendChild(errBox);
  }

  const btnRow = document.createElement('div');
  btnRow.style.display = 'flex';
  btnRow.style.gap = '10px';
  btnRow.style.marginTop = '18px';

  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'save-btn';
  cancelBtn.style.background = 'var(--bg-elev)';
  cancelBtn.style.color = 'var(--white)';
  cancelBtn.style.border = '1px solid var(--line)';
  cancelBtn.textContent = 'Huỷ';
  cancelBtn.disabled = renameBusy;
  cancelBtn.onclick = ()=>{ renameModalOpen=false; render(); };

  const saveBtn = document.createElement('button');
  saveBtn.className = 'save-btn';
  saveBtn.textContent = renameBusy ? 'Đang lưu…' : 'Lưu';
  saveBtn.disabled = renameBusy;
  saveBtn.onclick = ()=> updateDisplayName(input.value);

  btnRow.appendChild(cancelBtn);
  btnRow.appendChild(saveBtn);
  card.appendChild(btnRow);
  overlay.appendChild(card);

  setTimeout(()=> input.focus(), 0);
  return overlay;
}

function renderClassroomConfirmModal(){
  const overlay = document.createElement('div');
  overlay.className = 'modal-backdrop';
  overlay.onclick = (e)=>{ if(e.target===overlay){ classroomConfirm=null; render(); } };

  const info = classroomConfirm;
  const isDelete = info.type === 'delete';
  const card = document.createElement('div');
  card.className = 'modal-card';
  card.innerHTML = `
    <div class="modal-title display">${isDelete ? 'Xoá' : 'Rời'} lớp "${escapeHtml(info.name)}"?</div>
    <p style="color:var(--ink-soft); font-size:14px; line-height:1.6; margin:0 0 4px;">
      ${isDelete
        ? 'Toàn bộ danh sách học sinh của lớp sẽ mất. Mã lớp cũ sẽ không dùng được nữa. Hành động này không thể hoàn tác.'
        : 'Bạn có thể vào lại lớp này sau bằng mã lớp nếu cần.'}
    </p>
  `;

  const btnRow = document.createElement('div');
  btnRow.style.display = 'flex';
  btnRow.style.gap = '10px';
  btnRow.style.marginTop = '22px';

  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'save-btn';
  cancelBtn.style.background = 'var(--bg-elev)';
  cancelBtn.style.color = 'var(--white)';
  cancelBtn.style.border = '1px solid var(--line)';
  cancelBtn.textContent = 'Huỷ';
  cancelBtn.onclick = ()=>{ classroomConfirm=null; render(); };

  const confirmBtn = document.createElement('button');
  confirmBtn.className = 'save-btn';
  confirmBtn.style.background = 'var(--coral)';
  confirmBtn.style.color = '#3a0d13';
  confirmBtn.textContent = isDelete ? 'Xoá lớp' : 'Rời lớp';
  confirmBtn.onclick = async ()=>{
    const id = info.id;
    classroomConfirm = null;
    if(isDelete) await deleteClassroom(id); else await leaveClassroom(id);
  };

  btnRow.appendChild(cancelBtn);
  btnRow.appendChild(confirmBtn);
  card.appendChild(btnRow);
  overlay.appendChild(card);
  return overlay;
}

/* 14-thong-bao.js — Hệ thống thông báo (chuông 🔔): tải danh sách, đánh dấu đã đọc, mở đúng bài/lớp liên quan
   (Phần 2897-3026 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

/* ---- notifications (chuông 🔔: bài mới / đã chấm xong) ---- */
function loadNotifications(){
  if(!AUTH.token) return;
  authorizedGet('/notifications/list')
    .then(res=>{ NOTIFICATIONS = res.notifications||[]; notificationsUnreadCount = res.unreadCount||0; notificationsLoadedOnce = true; renderUnlessTyping(); })
    .catch(()=>{ /* im lặng — chuông không quan trọng bằng nội dung chính của app */ });
}

function markNotificationRead(id){
  const n = NOTIFICATIONS.find(x=>x.id===id);
  if(n && !n.read){ n.read = true; notificationsUnreadCount = Math.max(0, notificationsUnreadCount-1); render(); }
  authorizedRequest('/notifications/read', { id }).catch(()=>{});
}

function markAllNotificationsRead(){
  if(notificationsUnreadCount===0) return;
  NOTIFICATIONS.forEach(n=> n.read = true);
  notificationsUnreadCount = 0;
  render();
  authorizedRequest('/notifications/read', { all:true }).catch(()=>{});
}

// Điều hướng khi bấm vào 1 thông báo cụ thể — mở đúng lớp/bài liên quan
// nếu lớp đó đã có sẵn trong danh sách lớp học (CLASSROOMS) trên máy.
function openNotificationTarget(n){
  markNotificationRead(n.id);
  notificationsPanelOpen = false;
  setView('classroom');
  if(n.classroomId){
    ensureClassroomsLoaded();
    const classroom = CLASSROOMS.find(c=>c.id===n.classroomId);
    if(classroom){
      if(AUTH.role === 'teacher') openTestManager(classroom.id, classroom.name);
      else openStudentTestList(classroom);
    }
  }
  render();
}

function timeAgoLabel(ts){
  const diffSec = Math.max(0, Math.round((Date.now()-ts)/1000));
  if(diffSec < 60) return 'vừa xong';
  const diffMin = Math.round(diffSec/60);
  if(diffMin < 60) return diffMin + ' phút trước';
  const diffHour = Math.round(diffMin/60);
  if(diffHour < 24) return diffHour + ' giờ trước';
  const diffDay = Math.round(diffHour/24);
  if(diffDay < 7) return diffDay + ' ngày trước';
  return new Date(ts).toLocaleDateString('vi-VN');
}

function renderBellButton(){
  const btn = document.createElement('button');
  btn.className = 'gear-btn bell-btn';
  btn.setAttribute('aria-label','Thông báo'); btn.setAttribute('title','Thông báo');
  btn.innerHTML = '🔔' + (notificationsUnreadCount>0 ? `<span class="bell-badge">${notificationsUnreadCount>9?'9+':notificationsUnreadCount}</span>` : '');
  btn.onclick = (e)=>{
    e.stopPropagation();
    notificationsPanelOpen = !notificationsPanelOpen;
    if(notificationsPanelOpen){ notificationsPanelFresh = true; loadNotifications(); }
    render();
  };
  return btn;
}

function renderNotificationsPanel(){
  const overlay = document.createElement('div');
  overlay.className = 'modal-backdrop settings-overlay' + (notificationsPanelFresh ? ' animate-in' : '');
  overlay.onclick = (e)=>{ if(e.target===overlay){ notificationsPanelOpen=false; render(); } };

  const panel = document.createElement('div');
  panel.className = 'settings-panel' + (notificationsPanelFresh ? ' animate-in' : '');

  const header = document.createElement('header');
  header.className = 'topbar';
  header.innerHTML = `<h1 class="display">🔔 Thông báo</h1>`;
  const headerActions = document.createElement('div');
  headerActions.style.cssText = 'display:flex; align-items:center; gap:14px;';
  if(notificationsUnreadCount>0){
    const markAllBtn = document.createElement('button');
    markAllBtn.textContent = 'Đọc hết';
    markAllBtn.style.cssText = 'background:none; border:none; color:var(--teal); font-size:12.5px; font-weight:600; cursor:pointer; padding:0;';
    markAllBtn.onclick = markAllNotificationsRead;
    headerActions.appendChild(markAllBtn);
  }
  const closeBtn = document.createElement('button');
  closeBtn.className = 'review-close'; closeBtn.setAttribute('aria-label','Đóng'); closeBtn.textContent = '✕';
  closeBtn.onclick = ()=>{ notificationsPanelOpen = false; render(); };
  headerActions.appendChild(closeBtn);
  header.appendChild(headerActions);
  panel.appendChild(header);

  const main = document.createElement('main');

  if(!notificationsLoadedOnce){
    const loading = document.createElement('div'); loading.className='tr-sub'; loading.style.padding='20px 0'; loading.style.textAlign='center';
    loading.textContent = 'Đang tải…';
    main.appendChild(loading);
  } else if(NOTIFICATIONS.length===0){
    const empty = document.createElement('div'); empty.style.textAlign='center'; empty.style.padding='28px 0 8px';
    empty.innerHTML = `<div style="font-size:32px; margin-bottom:8px;">🔔</div><div class="tr-sub">Chưa có thông báo nào.</div>`;
    main.appendChild(empty);
  } else {
    const list = document.createElement('div');
    list.style.cssText = 'display:flex; flex-direction:column; gap:8px;';
    NOTIFICATIONS.forEach(n=>{
      const item = document.createElement('div');
      item.style.cssText = `display:flex; gap:10px; padding:12px; border-radius:12px; cursor:pointer; background:${n.read?'transparent':'var(--bg-elev)'}; border:1px solid ${n.read?'transparent':'var(--line)'};`;
      const icon = n.type==='essay_graded' ? '✅' : '📝';
      item.innerHTML = `
        <div style="font-size:20px; flex-shrink:0;">${icon}</div>
        <div style="flex:1; min-width:0;">
          <div style="font-size:13.5px; font-weight:${n.read?'500':'700'};">${escapeHtml(n.title)}</div>
          ${n.body ? `<div class="tr-sub" style="margin-top:2px;">${escapeHtml(n.body)}</div>` : ''}
          <div class="tr-sub" style="margin-top:3px; font-size:11px;">${timeAgoLabel(n.createdAt)}</div>
        </div>
        ${n.read ? '' : '<div style="width:8px; height:8px; border-radius:50%; background:var(--teal); flex-shrink:0; margin-top:5px;"></div>'}
      `;
      item.onclick = ()=> openNotificationTarget(n);
      list.appendChild(item);
    });
    main.appendChild(list);
  }

  panel.appendChild(main);
  overlay.appendChild(panel);
  notificationsPanelFresh = false;
  return overlay;
}

/* 15-quan-ly-bai-kiem-tra.js — Giáo viên: mở/đóng trang quản lý bài kiểm tra của 1 lớp, tạo/xoá/đổi tên bài kiểm tra, tạo/sửa/xoá câu hỏi, nén & tải ảnh câu hỏi lên
   (Phần 3027-3244 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

/* ---- tests / quizzes (teacher creates, tied to one classroom) ---- */
async function authorizedGet(path){
  const res = await fetch(apiUrl(path), { headers:{'Authorization':'Bearer '+AUTH.token} });
  if(res.status===401){ await logout(true); throw new Error('Phiên đăng nhập đã hết hạn, hãy đăng nhập lại'); }
  const data = await res.json().catch(()=>({}));
  if(!res.ok) throw new Error(data.error || ('HTTP '+res.status));
  return data;
}

function openTestManager(classroomId, classroomName){
  testManagerClassroom = { id: classroomId, name: classroomName };
  testManagerFresh = true;
  testError = '';
  TESTS = [];
  testsLoading = true;
  render();
  fetchTests(classroomId)
    .then(list=>{ TESTS = list; })
    .catch(e=>{ testError = e.message || 'Lỗi tải bài kiểm tra'; })
    .finally(()=>{ testsLoading = false; render(); });
}

function closeTestManager(){
  testManagerClassroom = null;
  testEditorOpen = null;
  questionEditorOpen = null;
  testSubmissionsOpen = null;
  submissionDetailOpen = null;
  essayGradeOpen = null;
  render();
}

async function fetchTests(classroomId){
  const res = await authorizedGet('/tests/list?classroomId=' + encodeURIComponent(classroomId));
  return res.tests || [];
}

async function createTest(title, testType){
  title = (title||'').trim();
  testType = testType==='essay' ? 'essay' : 'mcq';
  if(!title){ testError = 'Nhập tên bài kiểm tra'; render(); return; }
  testBusy = true; testError = ''; render();
  try{
    const res = await authorizedRequest('/tests/create', { classroomId: testManagerClassroom.id, title, testType });
    TESTS = [{ id:res.id, title:res.title, questionCount:0, createdAt:res.createdAt, updatedAt:res.updatedAt, testType:res.testType, published:false, hasAttachment:false }, ...TESTS];
    toast('Đã tạo bài kiểm tra "' + title + '" ✓');
  }catch(e){
    testError = e.message || 'Tạo bài kiểm tra thất bại';
  }
  testBusy = false; render();
}

async function deleteTest(id){
  testBusy = true; render();
  try{
    await authorizedRequest('/tests/delete', { testId: id });
    TESTS = TESTS.filter(t=>t.id!==id);
    if(testEditorOpen && testEditorOpen.id===id) testEditorOpen = null;
    toast('Đã xoá bài kiểm tra');
  }catch(e){
    toast('Lỗi: ' + (e.message||''));
  }
  testBusy = false; render();
}

async function openTestEditor(testId){
  try{
    const detail = await authorizedGet('/tests/get?testId=' + encodeURIComponent(testId));
    detail._deadlineDraftOn = !!detail.deadlineAt;   // UI-only flag, not sent to server
    detail._timeLimitDraftOn = !!detail.timeLimitMinutes;  // UI-only flag, not sent to server
    testEditorOpen = detail;
    testEditorFresh = true;
    testTitleEditing = false;
  }catch(e){
    toast('Lỗi: ' + (e.message||''));
  }
  render();
}

async function renameTestTitle(newTitle){
  newTitle = (newTitle||'').trim();
  if(!newTitle) return;
  testBusy = true; render();
  try{
    await authorizedRequest('/tests/rename', { testId: testEditorOpen.id, title: newTitle });
    testEditorOpen.title = newTitle;
    const idx = TESTS.findIndex(t=>t.id===testEditorOpen.id);
    if(idx>=0) TESTS[idx].title = newTitle;
    testTitleEditing = false;
  }catch(e){
    toast('Lỗi: ' + (e.message||''));
  }
  testBusy = false; render();
}

function defaultDataForType(type){
  if(type==='mcq') return { options:['','','',''], correctIndex:0 };
  if(type==='true_false') return { items:[
    {text:'', correct:true}, {text:'', correct:true}, {text:'', correct:true}, {text:'', correct:true}
  ]};
  if(type==='essay') return { rubric:'' };
  return { accepted:[''] };
}

function openQuestionEditor(mode, question, presetType){
  questionError = '';
  if(mode==='add'){
    const type = presetType || 'mcq';
    questionEditorOpen = { mode:'add', type, prompt:'', imageData:null, data: defaultDataForType(type) };
  } else {
    questionEditorOpen = {
      mode:'edit', id: question.id, type: question.type, prompt: question.prompt,
      imageData: question.imageData || null, data: JSON.parse(JSON.stringify(question.data))
    };
  }
  questionEditorFresh = true;
  render();
}

async function compressImageFile(file, maxDim, quality){
  maxDim = maxDim || 1000;
  quality = quality || 0.8;
  const dataUrl = await new Promise((resolve,reject)=>{
    const reader = new FileReader();
    reader.onload = ()=> resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  const img = await new Promise((resolve,reject)=>{
    const el = new Image();
    el.onload = ()=> resolve(el);
    el.onerror = reject;
    el.src = dataUrl;
  });
  let width = img.width, height = img.height;
  if(width > maxDim || height > maxDim){
    const scale = maxDim / Math.max(width, height);
    width = Math.round(width*scale);
    height = Math.round(height*scale);
  }
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  canvas.getContext('2d').drawImage(img, 0, 0, width, height);
  const outMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
  const outDataUrl = canvas.toDataURL(outMime, quality);
  return { mime: outMime, base64: outDataUrl.split(',')[1] };
}

async function uploadQuestionImage(file){
  questionImageProcessing = true; render();
  try{
    const { mime, base64 } = await compressImageFile(file);
    if(base64.length > 1_800_000){
      toast('Ảnh vẫn còn quá lớn sau khi nén, hãy thử ảnh khác');
    } else {
      questionEditorOpen.imageData = 'data:' + mime + ';base64,' + base64;
    }
  }catch(e){
    toast('Lỗi xử lý ảnh: ' + (e.message||''));
  }
  questionImageProcessing = false; render();
}

async function saveQuestion(){
  const q = questionEditorOpen;
  const prompt = (q.prompt||'').trim();
  if(!prompt){ questionError = 'Nhập nội dung câu hỏi'; render(); return; }
  if(q.type==='mcq'){
    const opts = q.data.options.map(o=>(o||'').trim());
    if(opts.some(o=>!o)){ questionError = 'Điền đủ 4 phương án'; render(); return; }
    q.data.options = opts;
  } else if(q.type==='short_answer'){
    const accepted = q.data.accepted.map(a=>(a||'').trim()).filter(Boolean);
    if(accepted.length===0){ questionError = 'Nhập ít nhất 1 đáp án đúng'; render(); return; }
    q.data.accepted = accepted;
  } else if(q.type==='true_false'){
    const items = q.data.items.map(it=>({ text:(it.text||'').trim(), correct: !!it.correct }));
    if(items.some(it=>!it.text)){ questionError = 'Điền đủ nội dung 4 ý a, b, c, d'; render(); return; }
    q.data.items = items;
  } else if(q.type==='essay'){
    q.data.rubric = (q.data.rubric||'').trim();
  }

  questionBusy = true; questionError = ''; render();
  try{
    if(q.mode==='add'){
      const res = await authorizedRequest('/tests/questions/add', {
        testId: testEditorOpen.id, type:q.type, prompt, imageData:q.imageData, data:q.data
      });
      testEditorOpen.questions.push({ id:res.id, type:q.type, prompt, imageData:q.imageData, data:q.data, orderIndex:res.orderIndex });
    } else {
      await authorizedRequest('/tests/questions/update', { questionId: q.id, prompt, imageData:q.imageData, data:q.data });
      const target = testEditorOpen.questions.find(x=>x.id===q.id);
      if(target){ target.prompt=prompt; target.imageData=q.imageData; target.data=q.data; target.type=q.type; }
    }
    const idx = TESTS.findIndex(t=>t.id===testEditorOpen.id);
    if(idx>=0) TESTS[idx].questionCount = testEditorOpen.questions.length;
    questionEditorOpen = null;
    toast('Đã lưu câu hỏi ✓');
  }catch(e){
    questionError = e.message || 'Lưu câu hỏi thất bại';
  }
  questionBusy = false; render();
}

async function deleteQuestion(id){
  testBusy = true; render();
  try{
    await authorizedRequest('/tests/questions/delete', { questionId: id });
    testEditorOpen.questions = testEditorOpen.questions.filter(q=>q.id!==id);
    const idx = TESTS.findIndex(t=>t.id===testEditorOpen.id);
    if(idx>=0) TESTS[idx].questionCount = testEditorOpen.questions.length;
    toast('Đã xoá câu hỏi');
  }catch(e){
    toast('Lỗi: ' + (e.message||''));
  }
  testBusy = false; render();
}

/* 16-dan-nhap-cau-hoi.js — Dán nhanh nhiều câu trắc nghiệm cùng lúc (bulk import) và giao diện trang quản lý bài kiểm tra (danh sách câu hỏi)
   (Phần 3245-3537 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

/* ---- Dán nhanh nhiều câu trắc nghiệm cùng lúc (bulk import) ----
   Nhận dạng văn bản dán vào theo định dạng phổ biến khi soạn đề trên Word:

     Câu 1: Nội dung câu hỏi...
     A. Phương án 1
     B. Phương án 2
     C. Phương án 3
     D. Phương án 4
     Đáp án: A

     Câu 2: ...

   Chấp nhận cả không có chữ "Câu", dấu ")" thay ".", "Đáp án đúng"/"ĐA"/
   "Answer", và số câu không cần liên tục. Bất cứ câu nào thiếu 1 trong 4
   phương án hoặc thiếu đáp án sẽ tự động bị bỏ qua khỏi bản xem trước —
   giáo viên luôn thấy trước số câu nhận diện được trước khi bấm Thêm. */
function parseBulkMCQ(text){
  const lines = (text||'').replace(/\r\n/g,'\n').split('\n');
  const qStartRe = /^\s*(?:Câu|Cau|Question)\s*\d+\s*[:.\)]?\s*(.*)$/i;
  const optRe = /^\s*([A-Da-d])[.\):]\s*(.+)$/;
  const ansRe = /^\s*(Đáp\s*án\s*(?:đúng)?|Dap\s*an|ĐA|DA|Answer|Correct)\b[^A-Da-d]*([A-Da-d])\s*\.?\s*$/i;

  const blocks = [];
  let cur = null;
  for(const raw of lines){
    const line = raw.trim();
    if(!line) continue;
    const qm = line.match(qStartRe);
    const om = !qm ? line.match(optRe) : null;
    const am = (!qm && !om) ? line.match(ansRe) : null;
    if(qm){
      cur = { promptLines: qm[1] ? [qm[1]] : [], options:{}, answer:null };
      blocks.push(cur);
    } else if(om && cur && Object.keys(cur.options).length < 4){
      cur.options[om[1].toUpperCase()] = om[2].trim();
    } else if(am && cur){
      cur.answer = am[2].toUpperCase();
    } else if(cur && Object.keys(cur.options).length===0){
      // still part of the question prompt (before any option line appears)
      cur.promptLines.push(line);
    }
  }

  const questions = [];
  const skipped = [];
  blocks.forEach((b,i)=>{
    const prompt = b.promptLines.join('\n').trim();
    const opts = ['A','B','C','D'].map(k=>b.options[k]);
    const complete = prompt && opts.every(Boolean) && b.answer && 'ABCD'.includes(b.answer);
    if(complete){
      questions.push({ prompt, options: opts, correctIndex: 'ABCD'.indexOf(b.answer) });
    } else {
      skipped.push(i+1);
    }
  });
  return { questions, skippedCount: skipped.length };
}

async function submitBulkImport(){
  const parsed = parseBulkMCQ(bulkImportOpen.text);
  if(parsed.questions.length===0){
    bulkImportOpen.error = 'Không nhận diện được câu hỏi nào hợp lệ — kiểm tra lại định dạng bên dưới.';
    render();
    return;
  }
  bulkImportOpen.busy = true; bulkImportOpen.error = ''; render();
  let addedCount = 0;
  try{
    for(const q of parsed.questions){
      const data = { options: q.options, correctIndex: q.correctIndex };
      const res = await authorizedRequest('/tests/questions/add', {
        testId: testEditorOpen.id, type:'mcq', prompt:q.prompt, imageData:null, data
      });
      testEditorOpen.questions.push({ id:res.id, type:'mcq', prompt:q.prompt, imageData:null, data, orderIndex:res.orderIndex });
      addedCount++;
    }
    const idx = TESTS.findIndex(t=>t.id===testEditorOpen.id);
    if(idx>=0) TESTS[idx].questionCount = testEditorOpen.questions.length;
    bulkImportOpen = null;
    toast(`Đã thêm ${addedCount} câu trắc nghiệm ✓` + (parsed.skippedCount ? ` (bỏ qua ${parsed.skippedCount} câu không nhận diện được)` : ''));
  }catch(e){
    bulkImportOpen.error = (addedCount>0 ? `Đã thêm ${addedCount} câu thì gặp lỗi: ` : 'Lỗi: ') + (e.message||'Thêm câu hỏi thất bại');
    bulkImportOpen.busy = false;
  }
  render();
}

function renderBulkImportModal(){
  const overlay = document.createElement('div');
  overlay.className = 'modal-backdrop';
  overlay.onclick = (e)=>{ if(e.target===overlay && !bulkImportOpen.busy){ bulkImportOpen=null; render(); } };

  const card = document.createElement('div');
  card.className = 'modal-card';
  card.innerHTML = `<div class="modal-title display">⚡ Dán nhanh nhiều câu</div>`;

  const help = document.createElement('div');
  help.className = 'tr-sub';
  help.style.marginBottom = '10px';
  help.innerHTML = `Dán nội dung nhiều câu trắc nghiệm cùng lúc (copy từ Word/Zalo...), mỗi câu theo đúng khuôn:`;
  card.appendChild(help);

  const example = document.createElement('pre');
  example.className = 'mono';
  example.style.cssText = 'font-size:11px; line-height:1.6; background:var(--bg); border:1px solid var(--line); border-radius:10px; padding:10px 12px; white-space:pre-wrap; color:var(--ink-faint); margin-bottom:12px;';
  example.textContent =
`Câu 1: Thủ đô của Việt Nam là gì?
A. Hà Nội
B. TP. Hồ Chí Minh
C. Đà Nẵng
D. Huế
Đáp án: A

Câu 2: 2 + 2 = ?
A. 3
B. 4
C. 5
D. 6
Đáp án: B`;
  card.appendChild(example);

  const field = document.createElement('div');
  field.className = 'field';
  field.innerHTML = `<label>Dán nội dung đề vào đây</label>`;
  const area = document.createElement('textarea');
  area.rows = 10;
  area.placeholder = 'Dán toàn bộ đề trắc nghiệm vào đây…';
  area.value = bulkImportOpen.text;
  area.disabled = bulkImportOpen.busy;
  field.appendChild(area);
  card.appendChild(field);

  const preview = document.createElement('div');
  preview.className = 'tr-sub';
  preview.style.margin = '2px 0 6px';
  const updatePreview = ()=>{
    const p = parseBulkMCQ(area.value);
    if(!area.value.trim()){ preview.textContent = ''; return; }
    preview.innerHTML = p.questions.length
      ? `<span style="color:var(--teal); font-weight:600;">✓ Nhận diện được ${p.questions.length} câu hợp lệ</span>` + (p.skippedCount ? ` · <span style="color:var(--coral);">${p.skippedCount} câu chưa đủ thông tin</span>` : '')
      : `<span style="color:var(--coral);">Chưa nhận diện được câu nào — kiểm tra lại định dạng</span>`;
  };
  area.oninput = ()=>{ bulkImportOpen.text = area.value; updatePreview(); };
  updatePreview();
  card.appendChild(preview);

  if(bulkImportOpen.error){
    const err = document.createElement('div');
    err.style.color = 'var(--coral)'; err.style.fontSize = '12px'; err.style.margin = '4px 0';
    err.textContent = bulkImportOpen.error;
    card.appendChild(err);
  }

  const btnRow = document.createElement('div');
  btnRow.style.display = 'flex'; btnRow.style.gap = '8px'; btnRow.style.marginTop = '14px';

  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'save-btn secondary-btn';
  cancelBtn.style.margin = '0'; cancelBtn.style.flex = '1';
  cancelBtn.textContent = 'Huỷ';
  cancelBtn.disabled = bulkImportOpen.busy;
  cancelBtn.onclick = ()=>{ bulkImportOpen=null; render(); };
  btnRow.appendChild(cancelBtn);

  const addBtn = document.createElement('button');
  addBtn.className = 'save-btn';
  addBtn.style.margin = '0'; addBtn.style.flex = '2';
  addBtn.textContent = bulkImportOpen.busy ? 'Đang thêm…' : '+ Thêm tất cả vào đề';
  addBtn.disabled = bulkImportOpen.busy;
  addBtn.onclick = submitBulkImport;
  btnRow.appendChild(addBtn);

  card.appendChild(btnRow);
  overlay.appendChild(card);
  return overlay;
}

function renderTestManager(){
  const wrap = document.createElement('div');
  wrap.style.display = 'contents';

  const header = document.createElement('header');
  header.className = 'topbar';
  header.innerHTML = `<h1 class="display">Bài kiểm tra</h1>`;
  wrap.appendChild(header);

  const main = document.createElement('main');

  const backLink = document.createElement('button');
  backLink.className = 'back-link';
  backLink.textContent = '← Lớp học';
  backLink.style.marginBottom = '14px';
  backLink.onclick = closeTestManager;
  main.appendChild(backLink);

  const subheading = document.createElement('div');
  subheading.className = 'display';
  subheading.style.fontSize = '19px'; subheading.style.fontWeight = '700'; subheading.style.marginBottom = '16px';
  subheading.textContent = testManagerClassroom.name;
  main.appendChild(subheading);

  if(testError){
    const errBox = document.createElement('div');
    errBox.style.color='var(--coral)'; errBox.style.fontSize='12px'; errBox.style.margin='0 0 10px';
    errBox.textContent = testError;
    main.appendChild(errBox);
  }

  const typeField = document.createElement('div');
  typeField.className = 'field';
  typeField.style.marginBottom = '10px';
  typeField.innerHTML = `<label>Loại bài kiểm tra sắp tạo</label>`;
  const typeRow = document.createElement('div');
  typeRow.style.display = 'flex'; typeRow.style.gap = '8px';
  [['mcq','📝 Trắc nghiệm'],['essay','✍️ Tự luận']].forEach(([val,label])=>{
    const b = document.createElement('button');
    b.type='button'; b.textContent=label;
    b.style.flex='1'; b.style.padding='10px'; b.style.borderRadius='9px'; b.style.fontSize='13px'; b.style.fontWeight='600';
    const active = newTestType===val;
    b.style.border = active ? '1px solid var(--teal)' : '1px solid var(--line)';
    b.style.background = active ? 'var(--teal)' : 'var(--bg-elev)';
    b.style.color = active ? 'var(--bg)' : 'var(--white)';
    b.onclick = ()=>{ newTestType = val; render(); };
    typeRow.appendChild(b);
  });
  typeField.appendChild(typeRow);
  main.appendChild(typeField);

  const typeHint = document.createElement('div');
  typeHint.className = 'tr-sub'; typeHint.style.marginBottom = '10px';
  typeHint.textContent = newTestType==='essay'
    ? 'Bài tự luận: học sinh xem đề bạn tải lên, chụp ảnh bài làm để nộp — bạn chấm Đạt/Chưa đạt, không cộng điểm số.'
    : 'Bài trắc nghiệm: gồm câu trắc nghiệm, đúng/sai, trả lời ngắn — chấm điểm tự động.';
  main.appendChild(typeHint);

  const formRow = document.createElement('div');
  formRow.style.display='flex'; formRow.style.gap='8px'; formRow.style.marginBottom='16px';
  const input = document.createElement('input');
  input.type='text'; input.placeholder='Tên bài kiểm tra, ví dụ: Kiểm tra 15 phút - Chương 1';
  input.style.flex='1'; input.style.background='var(--bg-elev)'; input.style.border='1px solid var(--line)';
  input.style.color='var(--white)'; input.style.borderRadius='10px'; input.style.padding='11px 12px'; input.style.fontSize='14px';
  input.onkeydown = (e)=>{ if(e.key==='Enter') createTest(input.value, newTestType); };
  const btn = document.createElement('button');
  btn.className='save-btn'; btn.style.width='auto'; btn.style.margin='0'; btn.style.padding='11px 16px'; btn.style.fontSize='14px';
  btn.textContent = testBusy ? '…' : '+ Tạo';
  btn.disabled = testBusy;
  btn.onclick = ()=> createTest(input.value, newTestType);
  formRow.appendChild(input); formRow.appendChild(btn);
  main.appendChild(formRow);

  if(testsLoading){
    const l = document.createElement('div'); l.className='tr-sub'; l.textContent='Đang tải…';
    main.appendChild(l);
  } else if(TESTS.length===0){
    const e = document.createElement('div'); e.className='tr-sub'; e.textContent='Chưa có bài kiểm tra nào trong lớp này.';
    main.appendChild(e);
  }

  TESTS.forEach(t=>{
    const card = document.createElement('div');
    card.className = 'test-card';
    card.onclick = ()=> openTestEditor(t.id);

    const icon = document.createElement('div');
    icon.className = 'test-icon';
    icon.textContent = t.testType==='essay' ? '✍️' : '📝';

    const info = document.createElement('div');
    info.className = 'test-info';
    info.innerHTML = `
      <div class="test-title">${escapeHtml(t.title)}</div>
      <div class="test-meta">${t.testType==='essay' ? 'Tự luận · ' : ''}${t.questionCount} câu hỏi</div>
    `;

    const delBtn = document.createElement('button');
    delBtn.className = 'subject-del'; delBtn.textContent = '🗑'; delBtn.title = 'Xoá bài kiểm tra';
    delBtn.onclick = (e)=>{ e.stopPropagation(); testConfirm = {type:'delete-test', id:t.id, label:t.title}; render(); };

    const chev = document.createElement('span');
    chev.className = 'test-chev';
    chev.textContent = '›';

    card.appendChild(icon);
    card.appendChild(info);
    card.appendChild(delBtn);
    card.appendChild(chev);
    main.appendChild(card);
  });

  wrap.appendChild(main);
  return wrap;
}

/* 17-soan-bai-kiem-tra.js — Giao diện soạn 1 bài kiểm tra chi tiết: sửa từng câu hỏi (trắc nghiệm/đúng-sai/trả lời ngắn/tự luận), và modal xác nhận xoá bài/câu hỏi
   (Phần 3538-4111 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

function renderTestEditor(){
  const wrap = document.createElement('div');
  wrap.style.display = 'contents';

  const header = document.createElement('header');
  header.className = 'topbar';
  header.innerHTML = `<h1 class="display">Soạn bài kiểm tra</h1>`;
  wrap.appendChild(header);

  const main = document.createElement('main');

  const backLink = document.createElement('button');
  backLink.className = 'back-link';
  backLink.textContent = '← ' + testManagerClassroom.name;
  backLink.style.marginBottom = '14px';
  backLink.onclick = ()=>{ testEditorOpen=null; testTitleEditing=false; render(); };
  main.appendChild(backLink);

  const titleRow = document.createElement('div');
  titleRow.style.display='flex'; titleRow.style.alignItems='center'; titleRow.style.gap='8px'; titleRow.style.marginBottom='18px';
  if(testTitleEditing){
    const tInput = document.createElement('input');
    tInput.type='text'; tInput.value = testEditorOpen.title;
    tInput.style.flex='1'; tInput.style.background='var(--bg-elev)'; tInput.style.border='1px solid var(--line)';
    tInput.style.color='var(--white)'; tInput.style.borderRadius='10px'; tInput.style.padding='10px 12px'; tInput.style.fontSize='16px'; tInput.style.fontWeight='600';
    tInput.onkeydown = (e)=>{ if(e.key==='Enter') renameTestTitle(tInput.value); };
    const saveT = document.createElement('button');
    saveT.className='save-btn'; saveT.style.width='auto'; saveT.style.margin='0'; saveT.style.padding='10px 14px';
    saveT.textContent='Lưu';
    saveT.onclick = ()=> renameTestTitle(tInput.value);
    titleRow.appendChild(tInput); titleRow.appendChild(saveT);
    setTimeout(()=>tInput.focus(), 0);
  } else {
    const h = document.createElement('div');
    h.className='display'; h.style.fontSize='19px'; h.style.fontWeight='700'; h.style.flex='1';
    h.textContent = testEditorOpen.title;
    const editT = document.createElement('button');
    editT.textContent='✎'; editT.title='Đổi tên bài kiểm tra';
    editT.style.background='none'; editT.style.border='none'; editT.style.color='var(--ink-faint)'; editT.style.fontSize='14px'; editT.style.cursor='pointer';
    editT.onclick = ()=>{ testTitleEditing=true; render(); };
    titleRow.appendChild(h); titleRow.appendChild(editT);
  }
  main.appendChild(titleRow);

  // --- publish / attempts / scores ---
  const publishBox = document.createElement('div');
  publishBox.className = 'toggle-row';
  publishBox.style.flexDirection = 'column';
  publishBox.style.alignItems = 'stretch';
  publishBox.style.gap = '12px';

  const publishRow = document.createElement('div');
  publishRow.style.display = 'flex'; publishRow.style.alignItems = 'center'; publishRow.style.justifyContent = 'space-between';
  publishRow.innerHTML = `
    <div class="tr-text">
      <div class="tr-title">${testEditorOpen.published ? 'Đã giao bài' : 'Bản nháp'}</div>
      <div class="tr-sub">${testEditorOpen.published ? 'Học sinh trong lớp đang thấy và làm được bài này.' : 'Chỉ mình bạn thấy — bật lên để học sinh làm bài.'}</div>
    </div>
    <label class="switch">
      <input type="checkbox" ${testEditorOpen.published?'checked':''} ${publishBusy?'disabled':''}>
      <span class="track"></span>
    </label>
  `;
  publishRow.querySelector('input').onchange = (e)=> publishTest(e.target.checked, testEditorOpen.maxAttempts, testEditorOpen.deadlineAt);
  publishBox.appendChild(publishRow);

  const attemptsRow = document.createElement('div');
  attemptsRow.style.display = 'flex'; attemptsRow.style.gap = '8px';
  [[1,'Chỉ 1 lần'],[null,'Không giới hạn']].forEach(([val,label])=>{
    const b = document.createElement('button');
    b.type='button'; b.textContent=label;
    b.style.flex='1'; b.style.padding='9px'; b.style.borderRadius='9px'; b.style.fontSize='12.5px'; b.style.fontWeight='600';
    const active = testEditorOpen.maxAttempts === val;
    b.style.border = active ? '1px solid var(--teal)' : '1px solid var(--line)';
    b.style.background = active ? 'var(--teal)' : 'var(--bg-elev)';
    b.style.color = active ? 'var(--bg)' : 'var(--white)';
    b.disabled = publishBusy;
    b.onclick = ()=> publishTest(!!testEditorOpen.published, val, testEditorOpen.deadlineAt);
    attemptsRow.appendChild(b);
  });
  publishBox.appendChild(attemptsRow);

  // --- hạn chót làm bài: "Không giới hạn" hoặc ngày giờ cụ thể ---
  const deadlineLabel = document.createElement('div');
  deadlineLabel.className = 'tr-sub';
  deadlineLabel.style.fontWeight = '600';
  deadlineLabel.style.margin = '2px 0 -2px';
  deadlineLabel.textContent = 'Hạn chót làm bài';
  publishBox.appendChild(deadlineLabel);

  const deadlineRow = document.createElement('div');
  deadlineRow.style.display = 'flex'; deadlineRow.style.gap = '8px';
  [[false,'Không giới hạn'],[true,'Có hạn chót']].forEach(([wantsDeadline,label])=>{
    const b = document.createElement('button');
    b.type='button'; b.textContent=label;
    b.style.flex='1'; b.style.padding='9px'; b.style.borderRadius='9px'; b.style.fontSize='12.5px'; b.style.fontWeight='600';
    const active = !!testEditorOpen._deadlineDraftOn === wantsDeadline;
    b.style.border = active ? '1px solid var(--amber)' : '1px solid var(--line)';
    b.style.background = active ? 'var(--amber)' : 'var(--bg-elev)';
    b.style.color = active ? 'var(--bg)' : 'var(--white)';
    b.disabled = publishBusy;
    b.onclick = ()=>{
      if(wantsDeadline){
        testEditorOpen._deadlineDraftOn = true;
        render();
      } else {
        testEditorOpen._deadlineDraftOn = false;
        publishTest(!!testEditorOpen.published, testEditorOpen.maxAttempts, null);
      }
    };
    deadlineRow.appendChild(b);
  });
  publishBox.appendChild(deadlineRow);

  if(testEditorOpen._deadlineDraftOn){
    const dlField = document.createElement('div');
    dlField.style.display = 'flex'; dlField.style.gap = '8px'; dlField.style.alignItems = 'center';
    const dlInput = document.createElement('input');
    dlInput.type = 'datetime-local';
    dlInput.value = toDatetimeLocalValue(testEditorOpen.deadlineAt);
    dlInput.min = toDatetimeLocalValue(Date.now());
    dlInput.disabled = publishBusy;
    dlInput.style.cssText = 'flex:1; background:var(--bg-elev); border:1px solid var(--line); border-radius:9px; padding:9px 10px; color:var(--white); font-size:13px; font-family:inherit;';
    dlInput.onchange = (e)=>{
      const val = e.target.value;
      if(!val) return;
      const ts = new Date(val).getTime();
      if(!Number.isFinite(ts)) return;
      publishTest(!!testEditorOpen.published, testEditorOpen.maxAttempts, ts);
    };
    dlField.appendChild(dlInput);
    publishBox.appendChild(dlField);

    const dlHint = document.createElement('div');
    dlHint.className = 'tr-sub';
    dlHint.style.margin = '-4px 0 0';
    dlHint.textContent = testEditorOpen.deadlineAt
      ? `Học sinh không mở/nộp bài được sau ${formatDeadline(testEditorOpen.deadlineAt)}.`
      : 'Chọn ngày giờ hết hạn ở trên.';
    publishBox.appendChild(dlHint);
  }

  // --- giới hạn thời gian làm bài: học sinh bấm vào làm là đồng hồ đếm
  // ngược bắt đầu chạy, hết giờ tự động nộp bài luôn, không cần xác nhận ---
  const timeLimitLabel = document.createElement('div');
  timeLimitLabel.className = 'tr-sub';
  timeLimitLabel.style.fontWeight = '600';
  timeLimitLabel.style.margin = '2px 0 -2px';
  timeLimitLabel.textContent = 'Giới hạn thời gian làm bài';
  publishBox.appendChild(timeLimitLabel);

  const timeLimitRow = document.createElement('div');
  timeLimitRow.style.display = 'flex'; timeLimitRow.style.gap = '8px';
  [[false,'Không giới hạn'],[true,'Có giới hạn']].forEach(([wantsLimit,label])=>{
    const b = document.createElement('button');
    b.type='button'; b.textContent=label;
    b.style.flex='1'; b.style.padding='9px'; b.style.borderRadius='9px'; b.style.fontSize='12.5px'; b.style.fontWeight='600';
    const active = !!testEditorOpen._timeLimitDraftOn === wantsLimit;
    b.style.border = active ? '1px solid var(--coral)' : '1px solid var(--line)';
    b.style.background = active ? 'var(--coral)' : 'var(--bg-elev)';
    b.style.color = active ? 'var(--bg)' : 'var(--white)';
    b.disabled = publishBusy;
    b.onclick = ()=>{
      if(wantsLimit){
        testEditorOpen._timeLimitDraftOn = true;
        render();
      } else {
        testEditorOpen._timeLimitDraftOn = false;
        publishTest(!!testEditorOpen.published, testEditorOpen.maxAttempts, undefined, null);
      }
    };
    timeLimitRow.appendChild(b);
  });
  publishBox.appendChild(timeLimitRow);

  if(testEditorOpen._timeLimitDraftOn){
    const tlField = document.createElement('div');
    tlField.style.display = 'flex'; tlField.style.flexWrap = 'wrap'; tlField.style.gap = '8px';
    [15, 30, 45, 60, 90].forEach(mins=>{
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip' + (testEditorOpen.timeLimitMinutes===mins ? ' active' : '');
      chip.textContent = mins + ' phút';
      chip.disabled = publishBusy;
      chip.onclick = ()=> publishTest(!!testEditorOpen.published, testEditorOpen.maxAttempts, undefined, mins);
      tlField.appendChild(chip);
    });
    publishBox.appendChild(tlField);

    const tlHint = document.createElement('div');
    tlHint.className = 'tr-sub';
    tlHint.style.margin = '2px 0 0';
    tlHint.textContent = testEditorOpen.timeLimitMinutes
      ? `Học sinh bấm vào làm bài là đồng hồ ${testEditorOpen.timeLimitMinutes} phút bắt đầu chạy — hết giờ tự động nộp, không kịp làm tiếp.`
      : 'Chọn số phút ở trên.';
    publishBox.appendChild(tlHint);
  }

  const scoresBtn = document.createElement('button');
  scoresBtn.className = 'save-btn';
  scoresBtn.style.background = 'var(--bg-elev)'; scoresBtn.style.color = 'var(--white)'; scoresBtn.style.border = '1px solid var(--line)';
  scoresBtn.style.margin = '0'; scoresBtn.style.fontSize = '13px'; scoresBtn.style.padding = '11px';
  scoresBtn.textContent = '📊 Xem điểm học sinh';
  scoresBtn.onclick = openTestSubmissions;
  publishBox.appendChild(scoresBtn);

  main.appendChild(publishBox);

  // --- tệp đề bài đính kèm (PDF/Word) — học sinh tải về làm trước khi vào phần trắc nghiệm ---
  const attachBox = document.createElement('div');
  attachBox.className = 'toggle-row';
  attachBox.style.flexDirection = 'column';
  attachBox.style.alignItems = 'stretch';
  attachBox.style.gap = '10px';
  attachBox.style.marginTop = '12px';

  const isEssayTest = testEditorOpen.testType === 'essay';
  const attachAccept = isEssayTest ? '.pdf,.doc,.docx,image/*' : '.pdf,.doc,.docx';

  const attachLabel = document.createElement('div');
  attachLabel.className = 'tr-sub';
  attachLabel.style.fontWeight = '600';
  attachLabel.textContent = isEssayTest ? '📎 Đề bài (ảnh/PDF/Word)' : '📎 Tệp đề bài (PDF/Word)';
  attachBox.appendChild(attachLabel);

  const attachHint = document.createElement('div');
  attachHint.className = 'tr-sub';
  attachHint.textContent = isEssayTest
    ? 'Học sinh sẽ xem/tải đề này về làm ra giấy, sau đó chụp ảnh bài làm để nộp ở từng câu bên dưới.'
    : 'Học sinh sẽ tải tệp này về làm trước, sau đó vào phần trắc nghiệm bên dưới để nộp đáp án.';
  attachBox.appendChild(attachHint);

  if(testEditorOpen.attachmentName){
    const fileRow = document.createElement('div');
    fileRow.style.display = 'flex'; fileRow.style.alignItems = 'center'; fileRow.style.gap = '10px';
    fileRow.style.background = 'var(--bg)'; fileRow.style.border = '1px solid var(--line)';
    fileRow.style.borderRadius = '10px'; fileRow.style.padding = '10px 12px';

    const attachMime = testEditorOpen.attachmentMime || '';
    const isPdf = attachMime.includes('pdf');
    const isImage = attachMime.startsWith('image/');
    if(isImage && testEditorOpen.attachmentData){
      const thumb = document.createElement('img');
      thumb.src = testEditorOpen.attachmentData;
      thumb.style.width = '32px'; thumb.style.height = '32px'; thumb.style.objectFit = 'cover'; thumb.style.borderRadius = '6px'; thumb.style.flexShrink = '0';
      fileRow.appendChild(thumb);
    } else {
      const icon = document.createElement('div');
      icon.style.fontSize = '20px'; icon.textContent = isPdf ? '📕' : '📄';
      fileRow.appendChild(icon);
    }

    const nameEl = document.createElement('div');
    nameEl.style.flex = '1'; nameEl.style.fontSize = '13px'; nameEl.style.fontWeight = '600';
    nameEl.style.overflow = 'hidden'; nameEl.style.textOverflow = 'ellipsis'; nameEl.style.whiteSpace = 'nowrap';
    nameEl.textContent = testEditorOpen.attachmentName;
    fileRow.appendChild(nameEl);

    if(testEditorOpen.attachmentData){
      const viewBtn = document.createElement('button');
      viewBtn.textContent = '👁';
      viewBtn.title = 'Xem trong app';
      viewBtn.style.cssText = 'background:none; border:none; color:var(--teal); font-size:16px; cursor:pointer; flex-shrink:0; padding:4px 6px;';
      viewBtn.onclick = ()=> openFilePreview({ name: testEditorOpen.attachmentName, mime: testEditorOpen.attachmentMime, dataUrl: testEditorOpen.attachmentData });
      fileRow.appendChild(viewBtn);

      const openBtn = document.createElement('a');
      openBtn.href = testEditorOpen.attachmentData;
      openBtn.download = testEditorOpen.attachmentName;
      openBtn.textContent = '⬇';
      openBtn.title = 'Tải xuống';
      openBtn.style.cssText = 'font-size:16px; text-decoration:none; padding:4px 6px; flex-shrink:0;';
      fileRow.appendChild(openBtn);
    }

    const delFileBtn = document.createElement('button');
    delFileBtn.textContent = '🗑';
    delFileBtn.title = 'Xoá tệp';
    delFileBtn.style.cssText = 'background:none; border:none; color:var(--coral); font-size:15px; cursor:pointer; flex-shrink:0; padding:4px 6px;';
    delFileBtn.disabled = testAttachmentBusy;
    delFileBtn.onclick = removeTestAttachment;
    fileRow.appendChild(delFileBtn);

    attachBox.appendChild(fileRow);

    const replaceLabel = document.createElement('label');
    replaceLabel.className = 'save-btn secondary-btn';
    replaceLabel.style.margin = '0'; replaceLabel.style.textAlign = 'center'; replaceLabel.style.cursor = 'pointer';
    replaceLabel.style.opacity = testAttachmentBusy ? '0.6' : '1';
    replaceLabel.textContent = testAttachmentBusy ? 'Đang tải lên…' : 'Thay tệp khác';
    const replaceInput = document.createElement('input');
    replaceInput.type = 'file'; replaceInput.accept = attachAccept; replaceInput.style.display = 'none';
    replaceInput.disabled = testAttachmentBusy;
    replaceInput.onchange = (e)=>{ const f = e.target.files[0]; if(f) uploadTestAttachment(f); e.target.value = ''; };
    replaceLabel.appendChild(replaceInput);
    attachBox.appendChild(replaceLabel);
  } else {
    const uploadLabel = document.createElement('label');
    uploadLabel.className = 'save-btn';
    uploadLabel.style.background = 'var(--bg-elev)'; uploadLabel.style.color = 'var(--white)'; uploadLabel.style.border = '1px solid var(--line)';
    uploadLabel.style.margin = '0'; uploadLabel.style.textAlign = 'center'; uploadLabel.style.cursor = 'pointer';
    uploadLabel.style.opacity = testAttachmentBusy ? '0.6' : '1';
    uploadLabel.textContent = testAttachmentBusy ? 'Đang tải lên…' : (isEssayTest ? '📎 Tải lên đề bài (ảnh/PDF/Word)' : '📎 Tải lên đề bài (PDF/Word)');
    const uploadInput = document.createElement('input');
    uploadInput.type = 'file'; uploadInput.accept = attachAccept; uploadInput.style.display = 'none';
    uploadInput.disabled = testAttachmentBusy;
    uploadInput.onchange = (e)=>{ const f = e.target.files[0]; if(f) uploadTestAttachment(f); e.target.value = ''; };
    uploadLabel.appendChild(uploadInput);
    attachBox.appendChild(uploadLabel);
  }

  main.appendChild(attachBox);

  if(testEditorOpen.questions.length===0){
    const e = document.createElement('div'); e.className='tr-sub'; e.style.marginBottom='6px';
    e.textContent = isEssayTest
      ? 'Chưa có câu hỏi nào — không bắt buộc phải thêm. Nếu để trống, học sinh sẽ có 1 khung nộp ảnh chung cho cả bài (giống nộp trực tiếp trên Azota).'
      : 'Chưa có câu hỏi nào.';
    main.appendChild(e);
  }

  if(!isEssayTest){
    const importLabel = document.createElement('label');
    importLabel.className = 'add-section-btn';
    importLabel.style.color = 'var(--amber)';
    importLabel.style.cursor = 'pointer';
    importLabel.textContent = '📎 Nhập đề từ file Word (tự động nhận diện)';
    const importInput = document.createElement('input');
    importInput.type = 'file'; importInput.accept = '.docx'; importInput.style.display = 'none';
    importInput.onchange = (e)=>{ const f = e.target.files[0]; if(f) handleFileImportPick(f); e.target.value = ''; };
    importLabel.appendChild(importInput);
    main.appendChild(importLabel);
    const importHint = document.createElement('div');
    importHint.className = 'tr-sub'; importHint.style.margin = '-10px 0 16px';
    importHint.textContent = 'Dùng cho file soạn theo khuôn "PHẦN I. Trắc nghiệm / PHẦN II. Đúng-Sai / PHẦN III. Trả lời ngắn" kèm đáp án "ĐA:...".';
    main.appendChild(importHint);
  }

  // Câu hỏi luôn được nhóm và hiển thị theo đúng thứ tự các phần cố định,
  // bất kể được tạo trước/sau — giáo viên bấm nút "+" trong từng phần để
  // thêm câu hỏi thuộc đúng phần đó. Một bài chỉ thuộc 1 loại (mcq hoặc
  // essay) nên chỉ hiển thị đúng nhóm phần tương ứng với loại đó.
  const SECTIONS = isEssayTest ? [
    ['essay', 'Câu hỏi tự luận (nộp ảnh, chấm Đạt/Chưa đạt)', '+ Thêm câu tự luận']
  ] : [
    ['mcq', 'Phần I. Trắc nghiệm', '+ Thêm câu trắc nghiệm'],
    ['true_false', 'Phần II. Đúng / Sai', '+ Thêm câu đúng/sai'],
    ['short_answer', 'Phần III. Trả lời ngắn', '+ Thêm câu trả lời ngắn']
  ];

  SECTIONS.forEach(([type, sectionLabel, addLabel])=>{
    const sectionQuestions = testEditorOpen.questions.filter(q=>q.type===type);

    const sectionHead = document.createElement('div');
    sectionHead.className = 'section-head';
    sectionHead.innerHTML = `<div class="section-title">${sectionLabel}</div><div class="tr-sub">${sectionQuestions.length} câu</div>`;
    main.appendChild(sectionHead);

    sectionQuestions.forEach((q,i)=>{
      const card = document.createElement('div');
      card.className = 'question-card';
      card.onclick = ()=> openQuestionEditor('edit', q);

      const badge = document.createElement('div');
      badge.className = 'question-badge';
      badge.textContent = i+1;

      const info = document.createElement('div');
      info.className = 'test-info';
      info.innerHTML = `<div class="subject-name" style="font-size:14px; font-weight:500; line-height:1.4;">${escapeHtml(q.prompt)}</div>`;

      card.appendChild(badge);
      card.appendChild(info);

      if(q.imageData){
        const thumb = document.createElement('img');
        thumb.src = q.imageData;
        thumb.style.width='44px'; thumb.style.height='44px'; thumb.style.objectFit='cover'; thumb.style.borderRadius='8px'; thumb.style.flexShrink='0';
        card.appendChild(thumb);
      }

      const delBtn = document.createElement('button');
      delBtn.className='subject-del'; delBtn.textContent='🗑'; delBtn.title='Xoá câu hỏi';
      delBtn.onclick = (e)=>{ e.stopPropagation(); testConfirm = {type:'delete-question', id:q.id, label: sectionLabel+' — Câu '+(i+1)}; render(); };
      card.appendChild(delBtn);

      main.appendChild(card);
    });

    const addBtn = document.createElement('button');
    addBtn.className = 'add-section-btn';
    addBtn.textContent = addLabel;
    addBtn.onclick = ()=> openQuestionEditor('add', null, type);
    main.appendChild(addBtn);

    if(type==='mcq'){
      const bulkBtn = document.createElement('button');
      bulkBtn.className = 'add-section-btn';
      bulkBtn.style.color = 'var(--amber)';
      bulkBtn.textContent = '⚡ Dán nhanh nhiều câu cùng lúc';
      bulkBtn.onclick = ()=>{ bulkImportOpen = { text:'', busy:false, error:'' }; render(); };
      main.appendChild(bulkBtn);
    }
  });

  wrap.appendChild(main);
  return wrap;
}

function renderQuestionEditor(){
  const wrap = document.createElement('div');
  wrap.style.display = 'contents';
  const q = questionEditorOpen;

  const header = document.createElement('header');
  header.className='topbar';
  header.innerHTML = `<h1 class="display">${q.mode==='add' ? 'Thêm câu hỏi' : 'Sửa câu hỏi'}</h1>`;
  wrap.appendChild(header);

  const main = document.createElement('main');

  const backLink = document.createElement('button');
  backLink.className = 'back-link';
  backLink.textContent = '← ' + testEditorOpen.title;
  backLink.style.marginBottom = '14px';
  backLink.disabled = questionBusy;
  backLink.onclick = ()=>{ if(!questionBusy){ questionEditorOpen=null; render(); } };
  main.appendChild(backLink);

  const typeLabelMap = { mcq:'Trắc nghiệm', true_false:'Đúng / Sai', short_answer:'Trả lời ngắn', essay:'Tự luận' };
  const typeField = document.createElement('div');
  typeField.className='field';
  typeField.innerHTML = `
    <label>Loại câu hỏi</label>
    <span class="question-type-tag ${q.type}" style="margin-top:2px;">${typeLabelMap[q.type]}</span>
  `;
  main.appendChild(typeField);

  const fPrompt = document.createElement('div');
  fPrompt.className='field';
  fPrompt.innerHTML = `<label>${q.type==='true_false' ? 'Đề bài chung (dẫn nhập cho 4 ý a, b, c, d)' : 'Nội dung câu hỏi'}</label>`;
  const promptArea = document.createElement('textarea');
  promptArea.value = q.prompt;
  promptArea.rows = 3;
  promptArea.placeholder = 'Nhập câu hỏi… hỗ trợ mọi ký tự, ví dụ: α, β, ≥, ½, "trích dẫn"';
  promptArea.oninput = ()=>{ q.prompt = promptArea.value; };
  fPrompt.appendChild(promptArea);
  main.appendChild(fPrompt);

  const fImage = document.createElement('div');
  fImage.className='field';
  fImage.innerHTML = `<label>Hình ảnh (không bắt buộc)</label>`;
  if(q.imageData){
    const previewWrap = document.createElement('div');
    previewWrap.style.position='relative'; previewWrap.style.display='inline-block'; previewWrap.style.marginBottom='8px';
    const img = document.createElement('img');
    img.src = q.imageData;
    img.style.maxWidth='160px'; img.style.maxHeight='160px'; img.style.borderRadius='10px'; img.style.display='block';
    const rmBtn = document.createElement('button');
    rmBtn.textContent='✕'; rmBtn.title='Xoá ảnh';
    rmBtn.style.position='absolute'; rmBtn.style.top='-8px'; rmBtn.style.right='-8px';
    rmBtn.style.width='24px'; rmBtn.style.height='24px'; rmBtn.style.borderRadius='50%';
    rmBtn.style.background='var(--coral)'; rmBtn.style.color='#3a0d13'; rmBtn.style.border='none'; rmBtn.style.fontSize='12px'; rmBtn.style.cursor='pointer';
    rmBtn.onclick = ()=>{ q.imageData = null; render(); };
    previewWrap.appendChild(img); previewWrap.appendChild(rmBtn);
    fImage.appendChild(previewWrap);
  } else {
    const fileBtn = document.createElement('label');
    fileBtn.className='save-btn';
    fileBtn.style.background='var(--bg-elev)'; fileBtn.style.color='var(--white)'; fileBtn.style.border='1px solid var(--line)';
    fileBtn.style.display='inline-block'; fileBtn.style.width='auto'; fileBtn.style.padding='10px 16px'; fileBtn.style.fontSize='13px'; fileBtn.style.cursor='pointer'; fileBtn.style.marginTop='0';
    fileBtn.textContent = questionImageProcessing ? 'Đang xử lý ảnh…' : '📷 Chọn ảnh';
    const fileInput = document.createElement('input');
    fileInput.type='file'; fileInput.accept='image/*'; fileInput.style.display='none';
    fileInput.onchange = ()=>{ if(fileInput.files[0]) uploadQuestionImage(fileInput.files[0]); };
    fileBtn.appendChild(fileInput);
    fImage.appendChild(fileBtn);
  }
  main.appendChild(fImage);

  if(q.type==='mcq'){
    const fOpts = document.createElement('div');
    fOpts.className='field';
    fOpts.innerHTML = `<label>4 phương án — chạm ○ để chọn đáp án đúng</label>`;
    q.data.options.forEach((opt,i)=>{
      const optRow = document.createElement('div');
      optRow.style.display='flex'; optRow.style.alignItems='center'; optRow.style.gap='8px'; optRow.style.marginBottom='8px';
      const radio = document.createElement('button');
      radio.type='button';
      radio.textContent = q.data.correctIndex===i ? '●' : '○';
      radio.title = 'Đánh dấu là đáp án đúng';
      radio.style.background='none'; radio.style.border='none'; radio.style.fontSize='18px'; radio.style.cursor='pointer'; radio.style.flexShrink='0';
      radio.style.color = q.data.correctIndex===i ? 'var(--teal)' : 'var(--ink-faint)';
      radio.onclick = ()=>{ q.data.correctIndex = i; render(); };
      const input = document.createElement('input');
      input.type='text'; input.value=opt; input.placeholder = 'Phương án ' + String.fromCharCode(65+i);
      input.style.flex='1'; input.style.background='var(--bg-elev)'; input.style.border='1px solid var(--line)';
      input.style.color='var(--white)'; input.style.borderRadius='9px'; input.style.padding='10px 11px'; input.style.fontSize='14px';
      input.oninput = ()=>{ q.data.options[i] = input.value; };
      optRow.appendChild(radio); optRow.appendChild(input);
      fOpts.appendChild(optRow);
    });
    main.appendChild(fOpts);
  } else if(q.type==='true_false'){
    const fTF = document.createElement('div');
    fTF.className='field';
    fTF.innerHTML = `<label>4 ý a, b, c, d — nhập nội dung và chọn Đúng/Sai cho từng ý</label>`;
    const hint = document.createElement('div');
    hint.className='tr-sub'; hint.style.marginBottom='10px';
    hint.textContent = 'Điểm câu này: đúng 1 ý = 0,1đ · 2 ý = 0,25đ · 3 ý = 0,5đ · 4 ý = 1đ.';
    fTF.appendChild(hint);
    q.data.items.forEach((it,i)=>{
      const itemBox = document.createElement('div');
      itemBox.className = 'tf-item';

      const itemLabel = document.createElement('div');
      itemLabel.className = 'tf-item-label';
      itemLabel.textContent = 'Ý ' + String.fromCharCode(97+i) + ')';
      itemBox.appendChild(itemLabel);

      const input = document.createElement('textarea');
      input.rows = 2;
      input.value = it.text;
      input.placeholder = 'Nội dung ý ' + String.fromCharCode(97+i);
      input.style.width='100%'; input.style.boxSizing='border-box'; input.style.background='var(--bg-elev)'; input.style.border='1px solid var(--line)';
      input.style.color='var(--white)'; input.style.borderRadius='9px'; input.style.padding='10px 11px'; input.style.fontSize='14px'; input.style.marginBottom='8px';
      input.oninput = ()=>{ it.text = input.value; };
      itemBox.appendChild(input);

      const row = document.createElement('div');
      row.style.display='flex'; row.style.gap='8px';
      [[true,'Đúng'],[false,'Sai']].forEach(([val,label])=>{
        const b = document.createElement('button');
        b.type='button'; b.textContent=label;
        b.style.flex='1'; b.style.padding='9px'; b.style.borderRadius='9px'; b.style.fontSize='13px'; b.style.fontWeight='600';
        b.style.border = it.correct===val ? '1px solid var(--teal)' : '1px solid var(--line)';
        b.style.background = it.correct===val ? 'var(--teal)' : 'var(--bg-elev)';
        b.style.color = it.correct===val ? 'var(--bg)' : 'var(--white)';
        b.onclick = ()=>{ it.correct = val; render(); };
        row.appendChild(b);
      });
      itemBox.appendChild(row);
      fTF.appendChild(itemBox);
    });
    main.appendChild(fTF);
  } else if(q.type==='essay'){
    const fEs = document.createElement('div');
    fEs.className='field';
    fEs.innerHTML = `<label>Hướng dẫn chấm (không bắt buộc)</label>`;
    const hint = document.createElement('div');
    hint.className='tr-sub'; hint.style.marginBottom='8px';
    hint.textContent = 'Học sinh sẽ nộp bài bằng cách chụp/tải ảnh lên (có thể nhiều ảnh). Bạn chấm bằng cách khoanh/vẽ lên ảnh và đánh giá Đạt/Chưa đạt — không cộng vào điểm bài kiểm tra.';
    fEs.appendChild(hint);
    const textarea = document.createElement('textarea');
    textarea.rows = 3;
    textarea.value = q.data.rubric || '';
    textarea.placeholder = 'Ví dụ: yêu cầu trình bày đủ 3 bước, ghi rõ đơn vị…';
    textarea.style.width='100%'; textarea.style.boxSizing='border-box'; textarea.style.background='var(--bg-elev)'; textarea.style.border='1px solid var(--line)';
    textarea.style.color='var(--white)'; textarea.style.borderRadius='9px'; textarea.style.padding='10px 11px'; textarea.style.fontSize='14px';
    textarea.oninput = ()=>{ q.data.rubric = textarea.value; };
    fEs.appendChild(textarea);
    main.appendChild(fEs);
  } else {
    const fSA = document.createElement('div');
    fSA.className='field';
    fSA.innerHTML = `<label>Đáp án được chấp nhận</label>`;
    const hint = document.createElement('div');
    hint.className='tr-sub'; hint.style.marginBottom='8px';
    hint.textContent = 'Có thể thêm nhiều cách viết đúng (không phân biệt hoa/thường khi chấm).';
    fSA.appendChild(hint);
    q.data.accepted.forEach((ans,i)=>{
      const ansRow = document.createElement('div');
      ansRow.style.display='flex'; ansRow.style.gap='8px'; ansRow.style.marginBottom='8px';
      const input = document.createElement('input');
      input.type='text'; input.value=ans; input.placeholder='Đáp án đúng';
      input.style.flex='1'; input.style.background='var(--bg-elev)'; input.style.border='1px solid var(--line)';
      input.style.color='var(--white)'; input.style.borderRadius='9px'; input.style.padding='10px 11px'; input.style.fontSize='14px';
      input.oninput = ()=>{ q.data.accepted[i] = input.value; };
      ansRow.appendChild(input);
      if(q.data.accepted.length>1){
        const rm = document.createElement('button');
        rm.textContent='✕'; rm.title='Xoá'; rm.style.background='none'; rm.style.border='none'; rm.style.color='var(--ink-faint)'; rm.style.fontSize='14px'; rm.style.cursor='pointer';
        rm.onclick = ()=>{ q.data.accepted.splice(i,1); render(); };
        ansRow.appendChild(rm);
      }
      fSA.appendChild(ansRow);
    });
    const addAns = document.createElement('button');
    addAns.type='button'; addAns.textContent='+ Thêm cách viết khác';
    addAns.className='back-link';
    addAns.onclick = ()=>{ q.data.accepted.push(''); render(); };
    fSA.appendChild(addAns);
    main.appendChild(fSA);
  }

  if(questionError){
    const errBox = document.createElement('div');
    errBox.style.color='var(--coral)'; errBox.style.fontSize='12px'; errBox.style.margin='0 0 12px';
    errBox.textContent = questionError;
    main.appendChild(errBox);
  }

  const saveBtn = document.createElement('button');
  saveBtn.className='save-btn';
  saveBtn.disabled = questionBusy || questionImageProcessing;
  saveBtn.textContent = questionBusy ? 'Đang lưu…' : 'Lưu câu hỏi';
  saveBtn.onclick = ()=> saveQuestion();
  main.appendChild(saveBtn);

  wrap.appendChild(main);
  return wrap;
}

function renderTestConfirmModal(){
  const overlay = document.createElement('div');
  overlay.className='modal-backdrop';
  overlay.onclick = (e)=>{ if(e.target===overlay){ testConfirm=null; render(); } };
  const info = testConfirm;
  const isTest = info.type === 'delete-test';
  const card = document.createElement('div');
  card.className='modal-card';
  card.innerHTML = `
    <div class="modal-title display">Xoá ${isTest?'bài kiểm tra':'câu hỏi'} "${escapeHtml(info.label)}"?</div>
    <p style="color:var(--ink-soft); font-size:14px; line-height:1.6; margin:0 0 4px;">
      ${isTest ? 'Toàn bộ câu hỏi và hình ảnh trong bài kiểm tra này sẽ bị xoá vĩnh viễn.' : 'Câu hỏi và hình ảnh đính kèm (nếu có) sẽ bị xoá vĩnh viễn.'}
    </p>
  `;
  const btnRow = document.createElement('div');
  btnRow.style.display='flex'; btnRow.style.gap='10px'; btnRow.style.marginTop='22px';
  const cancelBtn = document.createElement('button');
  cancelBtn.className='save-btn'; cancelBtn.style.background='var(--bg-elev)'; cancelBtn.style.color='var(--white)'; cancelBtn.style.border='1px solid var(--line)';
  cancelBtn.textContent='Huỷ';
  cancelBtn.onclick = ()=>{ testConfirm=null; render(); };
  const confirmBtn = document.createElement('button');
  confirmBtn.className='save-btn'; confirmBtn.style.background='var(--coral)'; confirmBtn.style.color='#3a0d13';
  confirmBtn.textContent='Xoá';
  confirmBtn.onclick = async ()=>{
    const id = info.id;
    testConfirm = null;
    if(isTest) await deleteTest(id); else await deleteQuestion(id);
  };
  btnRow.appendChild(cancelBtn); btnRow.appendChild(confirmBtn);
  card.appendChild(btnRow);
  overlay.appendChild(card);
  return overlay;
}

/* 18-xem-de-bai-dinh-kem.js — Xem trước đề bài đính kèm (PDF/Word/ảnh) ngay trong app bằng pdf.js/mammoth.js, tải lên/xoá tệp đề bài, và giao bài (bật/tắt bản nháp)
   (Phần 4112-4462 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

/* ---- giao bài & xem điểm (giáo viên) ---- */
/* ---- Xem đề bài (PDF/Word) ngay trong app, không cần tải về ----
   PDF: KHÔNG dùng <iframe> nhúng PDF nữa — nhiều trình duyệt di động (đặc
   biệt app đã "Thêm vào màn hình chính" trên iPhone) không có sẵn khung xem
   PDF nhúng trong iframe, chỉ hiện màn hình trắng. Thay vào đó dùng pdf.js
   (thư viện mã nguồn mở của Mozilla) để tự vẽ từng trang ra <canvas> — cách
   này chạy được trên mọi trình duyệt/webview vì canvas là chuẩn web cơ bản.
   .docx: chuyển sang HTML để đọc ngay bằng thư viện mammoth.js.
   Cả 2 thư viện đều chạy hoàn toàn trên máy người dùng (không gửi file lên
   đâu cả), tải từ CDN đúng lúc cần, không tải sẵn để không làm nặng app lúc
   mở lần đầu.
   .doc (định dạng Word cũ) không có cách xem trong trình duyệt, chỉ tải về. */
let _mammothLoadPromise = null;
function ensureMammothLoaded(){
  if(window.mammoth) return Promise.resolve();
  if(_mammothLoadPromise) return _mammothLoadPromise;
  _mammothLoadPromise = new Promise((resolve, reject)=>{
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/mammoth@1.7.0/mammoth.browser.min.js';
    s.onload = ()=> resolve();
    s.onerror = ()=>{ _mammothLoadPromise = null; reject(new Error('Cần có mạng để mở trình xem Word lần đầu')); };
    document.head.appendChild(s);
  });
  return _mammothLoadPromise;
}

let _pdfjsLoadPromise = null;
function ensurePdfJsLoaded(){
  if(window.pdfjsLib) return Promise.resolve();
  if(_pdfjsLoadPromise) return _pdfjsLoadPromise;
  _pdfjsLoadPromise = new Promise((resolve, reject)=>{
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
    s.onload = ()=>{
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
      resolve();
    };
    s.onerror = ()=>{ _pdfjsLoadPromise = null; reject(new Error('Cần có mạng để mở trình xem PDF lần đầu')); };
    document.head.appendChild(s);
  });
  return _pdfjsLoadPromise;
}

function dataUrlToArrayBuffer(dataUrl){
  const base64 = dataUrl.slice(dataUrl.indexOf(',')+1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

async function openFilePreview(file){
  // file: {name, mime, dataUrl}
  filePreviewOpen = {
    name: file.name, mime: file.mime, dataUrl: file.dataUrl, objectUrl: null,
    html: null, pages: [], totalPages: 0, truncated: false, loading: true, error: ''
  };
  render();

  if(file.mime === 'application/msword'){
    filePreviewOpen.loading = false;
    filePreviewOpen.error = 'Trình xem trong app chưa đọc được định dạng .doc cũ này. Hãy tải về máy để xem, hoặc nhờ giáo viên xuất lại dạng .docx hoặc PDF.';
    render();
    return;
  }

  // objectUrl chỉ dùng cho nút "Mở trong trình duyệt" dự phòng — không còn
  // dùng để nhúng iframe nữa.
  try{
    const resp = await fetch(file.dataUrl);
    const blob = await resp.blob();
    filePreviewOpen.objectUrl = URL.createObjectURL(blob);
  }catch(e){ /* vẫn còn dataUrl gốc để dùng tạm nếu bước này lỗi */ }

  if(file.mime === 'application/pdf'){
    try{
      await ensurePdfJsLoaded();
      const arrayBuffer = dataUrlToArrayBuffer(file.dataUrl);
      const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;
      const maxPages = Math.min(pdf.numPages, 40); // chặn tài liệu quá dài làm máy yếu bị đơ
      filePreviewOpen.totalPages = pdf.numPages;
      filePreviewOpen.truncated = pdf.numPages > maxPages;
      const containerWidth = Math.min(document.documentElement.clientWidth - 24, 720);
      for(let i=1; i<=maxPages; i++){
        // Người dùng có thể đã đóng preview hoặc mở tệp khác trong lúc đang vẽ dở — dừng lại luôn.
        if(!filePreviewOpen || filePreviewOpen.dataUrl !== file.dataUrl) return;
        const page = await pdf.getPage(i);
        if(!filePreviewOpen || filePreviewOpen.dataUrl !== file.dataUrl) return;
        const unscaled = page.getViewport({ scale: 1 });
        const scale = (containerWidth / unscaled.width) * Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        canvas.className = 'file-preview-page';
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        if(!filePreviewOpen || filePreviewOpen.dataUrl !== file.dataUrl) return;
        filePreviewOpen.pages.push(canvas);
        filePreviewOpen.loading = false; // hiện dần từng trang ngay khi vẽ xong, không cần đợi hết tài liệu
        // Nối trực tiếp vào DOM thay vì gọi render() toàn app mỗi trang —
        // render() xoá sạch rồi dựng lại cả cây DOM, làm animation mở modal
        // chạy lại từ đầu mỗi lần → nhấp nháy liên tục cho tới khi xong hết
        // trang. Chỉ khi khung xem chưa từng được vẽ ra (hiếm) mới cần render().
        if(filePreviewOpen.pagesWrapEl && filePreviewOpen.pagesWrapEl.isConnected){
          filePreviewOpen.pagesWrapEl.appendChild(canvas);
          if(filePreviewOpen.statusEl && i < maxPages){
            filePreviewOpen.statusEl.textContent = `Đang tải thêm trang… (${filePreviewOpen.pages.length}/${filePreviewOpen.totalPages})`;
          }
        } else {
          render();
        }
      }
      // Xong toàn bộ — cập nhật dòng trạng thái tại chỗ, không gọi render() để tránh giật hình lần cuối.
      if(filePreviewOpen.statusEl){
        if(filePreviewOpen.truncated){
          filePreviewOpen.statusEl.style.cssText = 'text-align:center; margin-top:10px;';
          filePreviewOpen.statusEl.textContent = `Chỉ xem trước ${filePreviewOpen.pages.length}/${filePreviewOpen.totalPages} trang đầu — tải xuống để xem đầy đủ.`;
        } else {
          filePreviewOpen.statusEl.remove();
        }
        filePreviewOpen.statusEl = null;
      }
      filePreviewOpen.loading = false;
    }catch(e){
      filePreviewOpen.error = 'Không mở được bản xem trước PDF trong app — vui lòng tải xuống hoặc bấm ↗ để mở trong trình duyệt.';
      filePreviewOpen.loading = false;
      render();
    }
    return;
  }

  if(file.mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'){
    try{
      await ensureMammothLoaded();
      const arrayBuffer = dataUrlToArrayBuffer(file.dataUrl);
      const result = await window.mammoth.convertToHtml({ arrayBuffer });
      filePreviewOpen.html = result.value || '<p><em>(Tài liệu trống)</em></p>';
    }catch(e){
      filePreviewOpen.error = (e && e.message) || 'Không mở được tệp này trong app — vui lòng tải về xem.';
    }
  }
  filePreviewOpen.loading = false;
  render();
}

function closeFilePreview(){
  if(filePreviewOpen && filePreviewOpen.objectUrl){
    try{ URL.revokeObjectURL(filePreviewOpen.objectUrl); }catch(e){ /* ignore */ }
  }
  filePreviewOpen = null;
  render();
}

function renderFilePreviewModal(){
  const f = filePreviewOpen;
  const overlay = document.createElement('div');
  overlay.className = 'file-preview-overlay';

  const bar = document.createElement('div');
  bar.className = 'file-preview-bar';
  const title = document.createElement('div');
  title.className = 'file-preview-title';
  title.textContent = f.name;
  bar.appendChild(title);

  const dlBtn = document.createElement('a');
  dlBtn.href = f.dataUrl; dlBtn.download = f.name;
  dlBtn.className = 'file-preview-icon-btn';
  dlBtn.textContent = '⬇';
  dlBtn.title = 'Tải xuống';
  bar.appendChild(dlBtn);

  if(f.mime === 'application/pdf'){
    // Dự phòng: mở bằng trình xem PDF thật của hệ điều hành/trình duyệt,
    // phòng khi máy quá yếu để pdf.js vẽ hoặc gặp file PDF lỗi/đặc biệt.
    const openTabBtn = document.createElement('a');
    openTabBtn.href = f.objectUrl || f.dataUrl;
    openTabBtn.target = '_blank';
    openTabBtn.rel = 'noopener';
    openTabBtn.className = 'file-preview-icon-btn';
    openTabBtn.textContent = '↗';
    openTabBtn.title = 'Mở trong trình duyệt';
    bar.appendChild(openTabBtn);
  }

  const closeBtn = document.createElement('button');
  closeBtn.className = 'file-preview-icon-btn';
  closeBtn.textContent = '✕';
  closeBtn.title = 'Đóng';
  closeBtn.onclick = closeFilePreview;
  bar.appendChild(closeBtn);
  overlay.appendChild(bar);

  const body = document.createElement('div');
  body.className = 'file-preview-body';

  if(f.mime === 'application/pdf'){
    if(f.error && !f.pages.length){
      const errWrap = document.createElement('div');
      errWrap.style.cssText = 'text-align:center; padding:40px 24px;';
      errWrap.innerHTML = `<div class="tr-sub" style="margin-bottom:18px;">${escapeHtml(f.error)}</div>`;
      const dlBtn2 = document.createElement('a');
      dlBtn2.href = f.dataUrl; dlBtn2.download = f.name;
      dlBtn2.className = 'save-btn';
      dlBtn2.style.cssText = 'max-width:240px; margin:0 auto; display:block; text-decoration:none;';
      dlBtn2.textContent = '⬇ Tải về xem';
      errWrap.appendChild(dlBtn2);
      body.appendChild(errWrap);
    } else {
      // Container "sống" — openFilePreview() nối thẳng canvas từng trang vào
      // đây khi vẽ xong, không gọi lại render() toàn app (tránh nhấp nháy).
      const pagesWrap = document.createElement('div');
      pagesWrap.className = 'pdf-pages';
      f.pages.forEach(canvas=> pagesWrap.appendChild(canvas));
      body.appendChild(pagesWrap);
      f.pagesWrapEl = pagesWrap;

      if(f.loading || f.truncated){
        const statusEl = document.createElement('div');
        statusEl.className = 'tr-sub';
        statusEl.style.cssText = f.loading
          ? 'text-align:center; padding:' + (f.pages.length ? '16px' : '48px 20px') + ';'
          : 'text-align:center; margin-top:10px;';
        statusEl.textContent = f.loading
          ? (f.pages.length ? `Đang tải thêm trang… (${f.pages.length}/${f.totalPages})` : 'Đang tải bản xem trước…')
          : `Chỉ xem trước ${f.pages.length}/${f.totalPages} trang đầu — tải xuống để xem đầy đủ.`;
        body.appendChild(statusEl);
        f.statusEl = f.loading ? statusEl : null; // hết loading + không cần cập nhật thêm thì thôi không giữ tham chiếu
      } else {
        f.statusEl = null;
      }
    }
  } else if(f.loading){
    const l = document.createElement('div');
    l.className = 'tr-sub';
    l.style.cssText = 'text-align:center; padding:48px 20px;';
    l.textContent = 'Đang tải trình xem…';
    body.appendChild(l);
  } else if(f.error){
    const errWrap = document.createElement('div');
    errWrap.style.cssText = 'text-align:center; padding:40px 24px;';
    const errMsg = document.createElement('div');
    errMsg.className = 'tr-sub';
    errMsg.style.marginBottom = '18px';
    errMsg.textContent = f.error;
    errWrap.appendChild(errMsg);
    const dlBtn2 = document.createElement('a');
    dlBtn2.href = f.dataUrl; dlBtn2.download = f.name;
    dlBtn2.className = 'save-btn';
    dlBtn2.style.cssText = 'max-width:240px; margin:0 auto; display:block; text-decoration:none;';
    dlBtn2.textContent = '⬇ Tải về xem';
    errWrap.appendChild(dlBtn2);
    body.appendChild(errWrap);
  } else if(f.html){
    const docWrap = document.createElement('div');
    docWrap.className = 'file-preview-doc';
    docWrap.innerHTML = f.html;
    body.appendChild(docWrap);
  }
  overlay.appendChild(body);
  return overlay;
}


async function uploadTestAttachment(file){
  if(!file) return;
  const ALLOWED_DOC = {
    'application/pdf': true,
    'application/msword': true,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': true
  };
  const isImage = file.type.startsWith('image/');
  if(!ALLOWED_DOC[file.type] && !isImage){
    toast('Chỉ nhận tệp PDF, Word (.pdf, .doc, .docx) hoặc ảnh (.jpg, .png, .webp)');
    return;
  }
  if(!isImage && file.size > 5.5 * 1024 * 1024){
    toast('Tệp quá lớn — vui lòng chọn tệp dưới khoảng 5MB');
    return;
  }
  testAttachmentBusy = true; testAttachmentError = ''; render();
  try{
    let dataUrl, mime, fileName;
    if(isImage){
      // Nén ảnh đề bài với độ phân giải cao hơn ảnh câu hỏi thường (giữ chữ
      // trong đề rõ để đọc), nhưng vẫn đủ nhỏ để lưu trong D1.
      const { mime: outMime, base64 } = await compressImageFile(file, 1800, 0.85);
      if(base64.length > 6_500_000){
        toast('Ảnh vẫn còn quá lớn sau khi nén, hãy thử ảnh khác');
        testAttachmentBusy = false; render();
        return;
      }
      mime = outMime; dataUrl = 'data:' + outMime + ';base64,' + base64; fileName = file.name;
    } else {
      dataUrl = await new Promise((resolve,reject)=>{
        const reader = new FileReader();
        reader.onload = ()=> resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      mime = file.type; fileName = file.name;
    }
    const res = await authorizedRequest('/tests/attachment/set', {
      testId: testEditorOpen.id, fileName, mime, data: dataUrl
    });
    testEditorOpen.attachmentName = res.attachmentName;
    testEditorOpen.attachmentMime = res.attachmentMime;
    testEditorOpen.attachmentData = dataUrl;
    const idx = TESTS.findIndex(t=>t.id===testEditorOpen.id);
    if(idx>=0) TESTS[idx].hasAttachment = true;
    toast('Đã tải lên đề bài ✓');
  }catch(e){
    testAttachmentError = e.message || 'Tải tệp lên thất bại';
    toast('Lỗi: ' + testAttachmentError);
  }
  testAttachmentBusy = false; render();
}

async function removeTestAttachment(){
  testAttachmentBusy = true; render();
  try{
    await authorizedRequest('/tests/attachment/remove', { testId: testEditorOpen.id });
    testEditorOpen.attachmentName = null;
    testEditorOpen.attachmentMime = null;
    testEditorOpen.attachmentData = null;
    const idx = TESTS.findIndex(t=>t.id===testEditorOpen.id);
    if(idx>=0) TESTS[idx].hasAttachment = false;
    toast('Đã xoá tệp đề bài');
  }catch(e){
    toast('Lỗi: ' + (e.message||''));
  }
  testAttachmentBusy = false; render();
}

async function publishTest(published, maxAttempts, deadlineAt, timeLimitMinutes){
  if(deadlineAt === undefined) deadlineAt = testEditorOpen.deadlineAt || null;
  if(timeLimitMinutes === undefined) timeLimitMinutes = testEditorOpen.timeLimitMinutes || null;
  publishBusy = true; render();
  try{
    const res = await authorizedRequest('/tests/publish', { testId: testEditorOpen.id, published, maxAttempts, deadlineAt, timeLimitMinutes });
    testEditorOpen.published = res.published;
    testEditorOpen.maxAttempts = res.maxAttempts;
    testEditorOpen.deadlineAt = res.deadlineAt || null;
    testEditorOpen.timeLimitMinutes = res.timeLimitMinutes || null;
    const idx = TESTS.findIndex(t=>t.id===testEditorOpen.id);
    if(idx>=0){
      TESTS[idx].published = res.published; TESTS[idx].maxAttempts = res.maxAttempts;
      TESTS[idx].deadlineAt = res.deadlineAt || null; TESTS[idx].timeLimitMinutes = res.timeLimitMinutes || null;
    }
    toast(res.published ? 'Đã giao bài cho học sinh ✓' : 'Đã chuyển về bản nháp');
  }catch(e){
    toast('Lỗi: ' + (e.message||''));
  }
  publishBusy = false; render();
}

/* 19-cham-bai-giao-vien.js — Giáo viên: trang xem điểm/danh sách bài nộp, xem chi tiết bài làm của 1 học sinh, và màn chấm câu tự luận (khoanh/vẽ lên ảnh bài làm)
   (Phần 4463-4840 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

function openTestSubmissions(){
  testSubmissionsOpen = { testId: testEditorOpen.id, title: testEditorOpen.title, testType: testEditorOpen.testType };
  TEST_SUBMISSIONS = [];
  testSubmissionsLoading = true;
  render();
  authorizedGet('/tests/submissions?testId=' + encodeURIComponent(testSubmissionsOpen.testId))
    .then(res=>{ TEST_SUBMISSIONS = res.submissions || []; })
    .catch(e=>{ toast('Lỗi: ' + (e.message||'')); })
    .finally(()=>{ testSubmissionsLoading = false; render(); });
}

function openSubmissionDetail(studentId){
  submissionDetailOpen = { testId: testSubmissionsOpen.testId, title: testSubmissionsOpen.title, testType: testSubmissionsOpen.testType, studentId };
  submissionDetailLoading = true;
  render();
  authorizedGet('/tests/submissions/detail?testId=' + encodeURIComponent(testSubmissionsOpen.testId) + '&studentId=' + encodeURIComponent(studentId))
    .then(res=>{ submissionDetailOpen = { testId: testSubmissionsOpen.testId, title: testSubmissionsOpen.title, testType: testSubmissionsOpen.testType, ...res }; })
    .catch(e=>{ toast('Lỗi: ' + (e.message||'')); submissionDetailOpen = null; })
    .finally(()=>{ submissionDetailLoading = false; render(); });
}

function renderTestSubmissions(){
  const wrap = document.createElement('div');
  wrap.style.display = 'contents';

  const header = document.createElement('header');
  header.className = 'topbar';
  header.innerHTML = `<h1 class="display">Điểm số</h1>`;
  wrap.appendChild(header);

  const main = document.createElement('main');
  const backLink = document.createElement('button');
  backLink.className = 'back-link';
  backLink.textContent = '← ' + testSubmissionsOpen.title;
  backLink.style.marginBottom = '14px';
  backLink.onclick = ()=>{ testSubmissionsOpen = null; render(); };
  main.appendChild(backLink);

  if(testSubmissionsLoading){
    const l = document.createElement('div'); l.className='tr-sub'; l.textContent='Đang tải…';
    main.appendChild(l);
  } else if(TEST_SUBMISSIONS.length===0){
    const e = document.createElement('div'); e.className='tr-sub'; e.textContent='Chưa có học sinh nào nộp bài.';
    main.appendChild(e);
  }

  const isEssayTest = testSubmissionsOpen.testType === 'essay';
  TEST_SUBMISSIONS.forEach(s=>{
    const row = document.createElement('div');
    row.className = 'subject-row';
    row.style.cursor = 'pointer';
    row.onclick = ()=> openSubmissionDetail(s.studentId);
    const pct = s.total>0 ? Math.round((s.score/s.total)*100) : 0;
    const pendingBadge = s.essayPendingCount>0
      ? `<div class="essay-status-badge pending" style="margin-top:4px;">⏳ ${s.essayPendingCount} câu chờ chấm</div>`
      : (isEssayTest ? `<div class="essay-status-badge pass" style="margin-top:4px;">✓ Đã chấm xong</div>` : '');
    const scoreHtml = isEssayTest ? '' :
      `<div class="mono" style="font-size:15px; font-weight:700; color:${pct>=50?'var(--teal)':'var(--coral)'}; flex-shrink:0;">${s.total>0 ? s.score+'/'+s.total : ''}</div>`;
    row.innerHTML = `
      <div class="subject-info">
        <div class="subject-name">${escapeHtml(personLabel(s))}</div>
        <div class="subject-meta">${s.attemptCount>1 ? 'Đã làm '+s.attemptCount+' lần' : 'Đã nộp bài'}</div>
        ${pendingBadge}
      </div>
      ${scoreHtml}
    `;
    main.appendChild(row);
  });

  wrap.appendChild(main);
  return wrap;
}

/* ---- xem/chấm bài của 1 học sinh (giáo viên) ---- */
function renderSubmissionDetail(){
  const wrap = document.createElement('div');
  wrap.style.display = 'contents';

  const header = document.createElement('header');
  header.className = 'topbar';
  header.innerHTML = `<h1 class="display" style="font-size:18px;">Bài làm học sinh</h1>`;
  wrap.appendChild(header);

  const main = document.createElement('main');
  const backLink = document.createElement('button');
  backLink.className = 'back-link';
  backLink.textContent = '← Điểm số';
  backLink.style.marginBottom = '14px';
  backLink.onclick = ()=>{ submissionDetailOpen = null; render(); };
  main.appendChild(backLink);

  if(submissionDetailLoading){
    const l = document.createElement('div'); l.className='tr-sub'; l.textContent='Đang tải…';
    main.appendChild(l);
    wrap.appendChild(main);
    return wrap;
  }

  const s = submissionDetailOpen;
  const nameEl = document.createElement('div');
  nameEl.className = 'subject-name'; nameEl.style.fontSize = '16px'; nameEl.style.marginBottom = '2px';
  nameEl.textContent = s.studentName || s.studentEmail;
  main.appendChild(nameEl);
  if(s.testType !== 'essay' && s.total>0){
    const scoreEl = document.createElement('div');
    scoreEl.className = 'tr-sub'; scoreEl.style.marginBottom = '16px';
    scoreEl.textContent = `Điểm trắc nghiệm/đúng-sai/trả lời ngắn: ${s.score}/${s.total}`;
    main.appendChild(scoreEl);
  }

  (s.detail||[]).forEach((d,i)=>{
    const qcard = document.createElement('div');
    qcard.className = 'qcard';

    const promptEl = document.createElement('div');
    promptEl.className = 'qcard-prompt';
    promptEl.textContent = `Câu ${i+1}: ${d.prompt}`;
    qcard.appendChild(promptEl);

    if(d.imageData){
      const img = document.createElement('img');
      img.src = d.imageData;
      img.style.maxWidth='100%'; img.style.maxHeight='180px'; img.style.borderRadius='10px'; img.style.display='block'; img.style.marginBottom='12px';
      qcard.appendChild(img);
    }

    if(d.type === 'essay'){
      const statusLabel = { pending:'⏳ Chờ chấm', pass:'✓ Đạt', fail:'✕ Chưa đạt' };
      const badge = document.createElement('div');
      badge.className = 'essay-status-badge ' + d.status;
      badge.textContent = statusLabel[d.status] || 'Chờ chấm';
      badge.style.marginBottom = '10px';
      qcard.appendChild(badge);

      if((d.submittedImages||[]).length===0){
        const noPhoto = document.createElement('div'); noPhoto.className='tr-sub'; noPhoto.textContent='Học sinh chưa nộp ảnh nào cho câu này.';
        qcard.appendChild(noPhoto);
      } else {
        const grid = document.createElement('div');
        grid.className = 'essay-photo-grid'; grid.style.marginBottom = '12px';
        const imagesToShow = (d.gradedImages && d.gradedImages.length ? d.gradedImages : d.submittedImages);
        imagesToShow.forEach((src,pi)=>{
          const thumb = document.createElement('div');
          thumb.className = 'essay-photo-thumb'; thumb.style.width='96px'; thumb.style.height='96px';
          const img = document.createElement('img'); img.src = src;
          img.onclick = ()=> openImageLightbox(imagesToShow, pi);
          thumb.appendChild(img);
          grid.appendChild(thumb);
        });
        qcard.appendChild(grid);

        if(d.note){
          const noteBox = document.createElement('div');
          noteBox.className = 'tr-sub'; noteBox.style.marginBottom='10px'; noteBox.style.fontStyle='italic';
          noteBox.textContent = 'Nhận xét: ' + d.note;
          qcard.appendChild(noteBox);
        }

        const gradeBtn = document.createElement('button');
        gradeBtn.className = 'save-btn';
        gradeBtn.style.width='auto'; gradeBtn.style.padding='9px 16px'; gradeBtn.style.fontSize='13px';
        gradeBtn.textContent = d.status==='pending' ? 'Chấm bài này' : 'Sửa lại điểm';
        gradeBtn.onclick = ()=> openEssayGrade(d);
        qcard.appendChild(gradeBtn);
      }
    } else if(d.type === 'mcq' && Array.isArray(d.options)){
      d.options.forEach((opt,oi)=>{
        const isPicked = opt === d.yourAnswer;
        const isCorrectOpt = opt === d.correctAnswer;
        const row = document.createElement('div');
        row.className = 'opt-row readonly' + (isCorrectOpt ? ' correct' : (isPicked ? ' wrong' : ''));
        let tagHtml = '';
        if(isCorrectOpt && isPicked) tagHtml = '<span class="opt-tag correct">✓ Học sinh chọn — Đúng</span>';
        else if(isCorrectOpt) tagHtml = '<span class="opt-tag correct">✓ Đáp án đúng</span>';
        else if(isPicked) tagHtml = '<span class="opt-tag picked">✕ Học sinh đã chọn</span>';
        row.innerHTML = `<div class="opt-badge${isCorrectOpt?' correct':(isPicked?' wrong':'')}">${String.fromCharCode(65+oi)}</div><div class="opt-text">${escapeHtml(opt)}</div>${tagHtml}`;
        qcard.appendChild(row);
      });
    } else if(d.type === 'true_false' && Array.isArray(d.items)){
      d.items.forEach((it,ii)=>{
        const itemBox = document.createElement('div');
        itemBox.className = 'tf-item';
        const itemLabel = document.createElement('div');
        itemLabel.className = 'tf-item-label';
        itemLabel.innerHTML = `${String.fromCharCode(97+ii)}) ${escapeHtml(it.text)}`;
        itemBox.appendChild(itemLabel);
        const optWrap = document.createElement('div');
        optWrap.className = 'tf-optwrap';
        [[true,'Đ','Đúng'],[false,'S','Sai']].forEach(([val,letter,label])=>{
          const isPicked = it.yourAnswer === val;
          const isCorrectOpt = it.correctAnswer === val;
          const row = document.createElement('div');
          row.className = 'opt-row readonly' + (isCorrectOpt ? ' correct' : (isPicked ? ' wrong' : ''));
          row.innerHTML = `<div class="opt-badge${isCorrectOpt?' correct':(isPicked?' wrong':'')}">${letter}</div><div class="opt-text">${label}</div>`;
          optWrap.appendChild(row);
        });
        itemBox.appendChild(optWrap);
        qcard.appendChild(itemBox);
      });
    } else if(d.type === 'short_answer'){
      const yourBox = document.createElement('div');
      yourBox.innerHTML = `<div class="sa-label">Câu trả lời của học sinh</div>`;
      const yourVal = document.createElement('div');
      yourVal.className = 'sa-box ' + (d.isCorrect ? 'correct' : 'wrong');
      yourVal.textContent = (d.yourAnswer && d.yourAnswer.trim()) ? d.yourAnswer : '(bỏ trống)';
      yourBox.appendChild(yourVal);
      qcard.appendChild(yourBox);
    }

    main.appendChild(qcard);
  });

  wrap.appendChild(main);
  return wrap;
}

/* ---- chấm 1 câu tự luận: từng ảnh một — viết/vẽ lên ảnh, xoay, thu phóng, gõ nhận xét dưới ảnh (giáo viên) ----
   Trạng thái mỗi ảnh nằm trong essayGradeOpen.pages[i] = { rot, strokes, comment }:
     • rot      — góc xoay 0/90/180/270 (độ, theo chiều kim đồng hồ)
     • strokes  — các nét vẽ dạng VECTOR [{color, width, pts:[{x,y}]}], toạ độ tính theo ẢNH GỐC
                  (chưa xoay) → xoay ảnh thì nét vẽ xoay theo, hoàn tác từng nét được, và bấm
                  Đạt/Chưa đạt hay chuyển ảnh qua lại (render() vẽ lại cả màn hình) cũng không mất nét.
     • comment  — nhận xét gõ dưới ảnh; khi lưu sẽ được in thành 1 dải chữ ngay dưới ảnh.
   essayGradeOpen.step: 0..n-1 = chấm lần lượt từng ảnh, n = màn "Tổng kết" (Đạt/Chưa đạt + nhận xét chung + Lưu). */
const EG_COLORS = ['#ff3b30', '#1fa463', '#2f6bff'];
const EG_COLOR_NAMES = ['đỏ', 'xanh lá', 'xanh dương'];
const EG_MAX_ZOOM = 8;   // thu phóng tối đa = 8 lần so với mức "vừa khung"

function openEssayGrade(d){
  const imgs = d.submittedImages || [];
  essayGradeOpen = {
    questionId: d.questionId, prompt: d.prompt, rubric: d.rubric || '',
    submittedImages: imgs, status: d.status==='pending' ? 'pass' : d.status,
    note: d.note || '', busy: false,
    step: 0, tool: 'draw', color: EG_COLORS[0],
    pages: imgs.map(()=>({ rot: 0, strokes: [], comment: '' })),
    imgEls: []
  };
  render();
}

/* ---- các hàm tiện ích: ảnh, xoay, toạ độ ---- */
function egImageOf(g, i){
  // Nạp mỗi ảnh đúng 1 lần, giữ lại giữa các lần render()
  let el = g.imgEls[i];
  if(!el){ el = new Image(); el.src = g.submittedImages[i]; g.imgEls[i] = el; }
  return el;
}
function egCanvasSize(img, rot){
  const w = img.naturalWidth, h = img.naturalHeight;
  return (rot % 180) ? { w: h, h: w } : { w: w, h: h };
}
// Đặt phép biến đổi để vẽ "ảnh gốc w×h" lên canvas đã xoay rot độ
function egApplyTransform(ctx, w, h, rot){
  if(rot===90) ctx.setTransform(0, 1, -1, 0, h, 0);
  else if(rot===180) ctx.setTransform(-1, 0, 0, -1, w, h);
  else if(rot===270) ctx.setTransform(0, -1, 1, 0, 0, w);
  else ctx.setTransform(1, 0, 0, 1, 0, 0);
}
// Từ toạ độ trên canvas (đã xoay) về toạ độ ảnh gốc — ngược lại với egApplyTransform
function egToImageCoords(cx, cy, w, h, rot){
  if(rot===90) return { x: cy, y: h - cx };
  if(rot===180) return { x: w - cx, y: h - cy };
  if(rot===270) return { x: w - cy, y: cx };
  return { x: cx, y: cy };
}
function egDrawStroke(ctx, s){
  ctx.strokeStyle = s.color; ctx.fillStyle = s.color; ctx.lineWidth = s.width;
  const p = s.pts;
  if(p.length === 1){
    ctx.beginPath(); ctx.arc(p[0].x, p[0].y, s.width/2, 0, Math.PI*2); ctx.fill();
    return;
  }
  ctx.beginPath(); ctx.moveTo(p[0].x, p[0].y);
  for(let i=1; i<p.length; i++) ctx.lineTo(p[i].x, p[i].y);
  ctx.stroke();
}
// Vẽ lại toàn bộ: ảnh (đã xoay) + các nét vẽ. Canvas có kích thước = ảnh sau khi xoay.
function egPaint(ctx, img, page){
  const w = img.naturalWidth, h = img.naturalHeight;
  const sz = egCanvasSize(img, page.rot);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, sz.w, sz.h);
  egApplyTransform(ctx, w, h, page.rot);
  ctx.drawImage(img, 0, 0, w, h);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  page.strokes.forEach(s=> egDrawStroke(ctx, s));
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/* ---- khung xem ảnh: vẽ bằng 1 ngón, 2 ngón để thu phóng/kéo, lăn chuột để thu phóng ---- */
function egBuildViewer(g, pi, onZoom){
  const img = egImageOf(g, pi);
  const page = g.pages[pi];

  const box = document.createElement('div');
  box.className = 'eg-viewport';
  const stage = document.createElement('div');
  stage.className = 'eg-stage';
  const canvas = document.createElement('canvas');
  stage.appendChild(canvas);
  box.appendChild(stage);
  const msg = document.createElement('div');
  msg.className = 'eg-viewport-msg';
  msg.textContent = 'Đang tải ảnh…';
  box.appendChild(msg);
  const ctx = canvas.getContext('2d');

  let ready = false;
  let fit = 1;                       // tỉ lệ để cả ảnh vừa khít khung
  const view = { s: 1, x: 0, y: 0 }; // tỉ lệ + vị trí hiện tại của ảnh trong khung
  const pointers = new Map();        // pointerId -> {x,y} (toạ độ trong khung)
  let stroke = null, panning = null, pinch = null;

  const paint = ()=> egPaint(ctx, img, page);
  const layout = ()=>{
    const sz = egCanvasSize(img, page.rot);
    canvas.width = sz.w; canvas.height = sz.h;
    canvas.style.width = sz.w + 'px'; canvas.style.height = sz.h + 'px';
    paint();
  };
  const computeFit = ()=>{
    const f = Math.min(box.clientWidth / canvas.width, box.clientHeight / canvas.height);
    fit = (isFinite(f) && f > 0) ? f : 1;
  };
  const clampScale = (s)=> Math.min(Math.max(s, fit), fit * EG_MAX_ZOOM);
  const clampView = ()=>{
    const vw = box.clientWidth, vh = box.clientHeight;
    view.s = clampScale(view.s);
    const cw = canvas.width * view.s, ch = canvas.height * view.s;
    view.x = cw <= vw ? (vw - cw) / 2 : Math.min(0, Math.max(vw - cw, view.x));
    view.y = ch <= vh ? (vh - ch) / 2 : Math.min(0, Math.max(vh - ch, view.y));
  };
  const apply = ()=>{
    stage.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.s + ')';
    if(onZoom) onZoom(view.s / fit);
  };
  const fitView = ()=>{ computeFit(); view.s = fit; clampView(); apply(); };
  const zoomAt = (px, py, s)=>{
    const ns = clampScale(s);
    const k = ns / view.s;
    view.x = px - (px - view.x) * k;
    view.y = py - (py - view.y) * k;
    view.s = ns;
    clampView(); apply();
  };

  // Chỉ bắt đầu khi ảnh đã tải xong VÀ khung đã được gắn vào trang (có kích thước thật)
  const boot = ()=>{
    if(!img.complete || !img.naturalWidth || !box.clientWidth) return;
    if(!ready){
      ready = true; msg.remove(); layout(); fitView();
      return;
    }
    // khung đổi kích thước (xoay điện thoại...) → giữ nguyên mức thu phóng tương đối
    const z = view.s / fit;
    computeFit(); view.s = fit * z; clampView(); apply();
  };
  if('ResizeObserver' in window){ new ResizeObserver(boot).observe(box); }
  else requestAnimationFrame(()=> requestAnimationFrame(boot));
  img.onload = boot;
  img.onerror = ()=>{ msg.textContent = 'Không tải được ảnh này.'; };

  /* --- điều khiển bằng chạm / chuột --- */
  const local = (e)=>{ const r = box.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const toImage = (e)=>{
    const r = canvas.getBoundingClientRect();     // đã tính cả phép thu phóng CSS
    const cx = (e.clientX - r.left) * (canvas.width / r.width);
    const cy = (e.clientY - r.top) * (canvas.height / r.height);
    return egToImageCoords(cx, cy, img.naturalWidth, img.naturalHeight, page.rot);
  };
  const strokeWidth = ()=> Math.max(2, Math.max(4, img.naturalWidth / 100) / (view.s / fit)); // nét luôn dày ~bằng nhau trên màn hình dù đang zoom bao nhiêu

  box.onpointerdown = (e)=>{
    if(!ready) return;
    if(e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try{ box.setPointerCapture(e.pointerId); }catch(_){ /* bỏ qua */ }
    pointers.set(e.pointerId, local(e));

    if(pointers.size === 2){
      // Ngón thứ 2 chạm vào → chuyển sang thu phóng/kéo ảnh, bỏ nét đang vẽ dở
      if(stroke){ page.strokes.pop(); stroke = null; paint(); }
      panning = null;
      const pts = Array.from(pointers.values());
      pinch = {
        dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1,
        mx: (pts[0].x + pts[1].x) / 2, my: (pts[0].y + pts[1].y) / 2,
        s: view.s, x: view.x, y: view.y
      };
      return;
    }
    if(pointers.size > 2) return;

    if(g.tool === 'draw'){
      const p = toImage(e);
      stroke = { color: g.color, width: strokeWidth(), pts: [p] };
      page.strokes.push(stroke);
      egApplyTransform(ctx, img.naturalWidth, img.naturalHeight, page.rot);
      egDrawStroke(ctx, stroke);                    // chấm tròn nhỏ ngay khi vừa chạm
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    } else {
      const l = local(e);
      panning = { sx: l.x, sy: l.y, vx: view.x, vy: view.y };
    }
  };

  box.onpointermove = (e)=>{
    if(!pointers.has(e.pointerId)) return;
    const l = local(e);
    pointers.set(e.pointerId, l);

    if(pinch && pointers.size >= 2){
      e.preventDefault();
      const pts = Array.from(pointers.values());
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const mx = (pts[0].x + pts[1].x) / 2, my = (pts[0].y + pts[1].y) / 2;
      const ns = clampScale(pinch.s * d / pinch.dist);
      const k = ns / pinch.s;
      view.s = ns;
      view.x = mx - (pinch.mx - pinch.x) * k;      // giữ điểm giữa 2 ngón "dính" với nội dung
      view.y = my - (pinch.my - pinch.y) * k;
      clampView(); apply();
      return;
    }
    if(stroke){
      e.preventDefault();
      const evs = (e.getCoalescedEvents && e.getCoalescedEvents().length) ? e.getCoalescedEvents() : [e];
      egApplyTransform(ctx, img.naturalWidth, img.naturalHeight, page.rot);
      ctx.strokeStyle = stroke.color; ctx.lineWidth = stroke.width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      evs.forEach((ev)=>{
        const p = toImage(ev);
        const last = stroke.pts[stroke.pts.length - 1];
        ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke();
        stroke.pts.push(p);
      });
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    } else if(panning){
      e.preventDefault();
      view.x = panning.vx + (l.x - panning.sx);
      view.y = panning.vy + (l.y - panning.sy);
      clampView(); apply();
    }
  };

  const pointerEnd = (e)=>{
    pointers.delete(e.pointerId);
    if(pointers.size < 2) pinch = null;
    if(pointers.size === 0){ stroke = null; panning = null; }
  };
  box.onpointerup = pointerEnd;
  box.onpointercancel = pointerEnd;
  box.oncontextmenu = (e)=> e.preventDefault();

  // Lăn chuột (máy tính): thu phóng quanh vị trí con trỏ
  box.addEventListener('wheel', (e)=>{
    if(!ready) return;
    e.preventDefault();
    const r = box.getBoundingClientRect();
    const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    zoomAt(e.clientX - r.left, e.clientY - r.top, view.s * Math.exp(-dy * 0.0015));
  }, { passive: false });

  const api = {
    el: box,
    zoom: (f)=>{ if(ready) zoomAt(box.clientWidth / 2, box.clientHeight / 2, view.s * f); },
    fit: ()=>{ if(ready) fitView(); },
    rotate: (dir)=>{
      if(!ready) return;
      page.rot = (page.rot + (dir > 0 ? 90 : 270)) % 360;
      layout(); fitView();
    },
    undo: ()=>{ if(ready && page.strokes.length){ page.strokes.pop(); paint(); } },
    clear: ()=>{
      if(!ready || !page.strokes.length) return;
      if(page.strokes.length > 1 && !confirm('Xoá toàn bộ nét vẽ trên ảnh này?')) return;
      page.strokes.length = 0; paint();
    },
    refreshCursor: ()=>{ box.style.cursor = g.tool === 'pan' ? 'grab' : 'crosshair'; }
  };
  api.refreshCursor();
  return api;
}

/* ---- thanh công cụ phía trên ảnh ---- */
function egBuildToolbar(g, viewer, zoomLabel){
  const bar = document.createElement('div');
  bar.className = 'eg-toolbar';
  const group = ()=>{ const d = document.createElement('div'); d.className = 'eg-group'; bar.appendChild(d); return d; };
  const btn = (parent, text, title, fn)=>{
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'eg-tool'; b.textContent = text;
    b.title = title; b.setAttribute('aria-label', title);
    b.onclick = fn;
    parent.appendChild(b);
    return b;
  };

  // Chế độ: vẽ / kéo ảnh
  const g1 = group();
  const drawBtn = btn(g1, '✏️ Vẽ', 'Vẽ, khoanh lên ảnh', ()=> setTool('draw'));
  const panBtn = btn(g1, '✋ Kéo', 'Kéo ảnh bằng 1 ngón', ()=> setTool('pan'));
  const setTool = (t)=>{
    g.tool = t;
    drawBtn.classList.toggle('active', t === 'draw');
    panBtn.classList.toggle('active', t === 'pan');
    viewer.refreshCursor();
  };

  // Màu bút
  const g2 = group();
  const swatches = EG_COLORS.map((c, i)=>{
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'eg-swatch'; b.style.background = c;
    b.title = 'Bút ' + EG_COLOR_NAMES[i]; b.setAttribute('aria-label', 'Bút ' + EG_COLOR_NAMES[i]);
    b.onclick = ()=> setColor(c);
    g2.appendChild(b);
    return b;
  });
  const setColor = (c)=>{
    g.color = c;
    swatches.forEach((b, i)=> b.classList.toggle('active', EG_COLORS[i] === c));
    if(g.tool !== 'draw') setTool('draw');
  };

  // Xoay ảnh
  const g3 = group();
  btn(g3, '↺', 'Xoay trái 90°', ()=> viewer.rotate(-1));
  btn(g3, '↻', 'Xoay phải 90°', ()=> viewer.rotate(1));

  // Thu phóng
  const g4 = group();
  btn(g4, '−', 'Thu nhỏ', ()=> viewer.zoom(1 / 1.5));
  g4.appendChild(zoomLabel);
  btn(g4, '+', 'Phóng to', ()=> viewer.zoom(1.5));
  btn(g4, 'Vừa', 'Vừa khung hình', ()=> viewer.fit());

  // Hoàn tác / xoá nét
  const g5 = group();
  btn(g5, '↩', 'Hoàn tác nét vừa vẽ', ()=> viewer.undo());
  btn(g5, '🗑', 'Xoá hết nét vẽ trên ảnh này', ()=> viewer.clear());

  setTool(g.tool);
  setColor(g.color);
  return bar;
}

/* ---- dải chọn ảnh: Ảnh 1 · Ảnh 2 · … · Tổng kết ---- */
function egPageTouched(p){ return p.strokes.length > 0 || p.rot !== 0 || !!(p.comment || '').trim(); }

function egGoto(step){
  const g = essayGradeOpen;
  if(!g || g.busy) return;
  g.step = step;
  render();
  const m = $app.querySelector('main');
  if(m) m.scrollTop = 0;
}

function egBuildStepper(g){
  const n = g.submittedImages.length;
  const row = document.createElement('div');
  row.className = 'eg-stepper';
  for(let i = 0; i <= n; i++){
    const isSummary = i === n;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'eg-step' + (i === g.step ? ' active' : '') + ((!isSummary && egPageTouched(g.pages[i])) ? ' touched' : '');
    b.textContent = isSummary ? 'Tổng kết' : ('Ảnh ' + (i + 1));
    b.onclick = ()=> egGoto(i);
    row.appendChild(b);
  }
  return row;
}

/* ---- bước chấm 1 ảnh: thanh công cụ, khung ảnh, ô nhận xét bên dưới, nút chuyển ảnh ---- */
function egBuildPageStep(g, pi){
  const n = g.submittedImages.length;
  const page = g.pages[pi];
  const root = document.createElement('div');

  const hint = document.createElement('div');
  hint.className = 'tr-sub'; hint.style.marginBottom = '4px';
  hint.textContent = 'Ảnh ' + (pi + 1) + '/' + n + ' — 1 ngón để viết/khoanh, 2 ngón để thu phóng và kéo ảnh (hoặc chọn ✋ Kéo).';
  root.appendChild(hint);

  const zoomLabel = document.createElement('span');
  zoomLabel.className = 'eg-zoom-label'; zoomLabel.textContent = '100%';
  const viewer = egBuildViewer(g, pi, (z)=>{ zoomLabel.textContent = Math.round(z * 100) + '%'; });
  root.appendChild(egBuildToolbar(g, viewer, zoomLabel));
  root.appendChild(viewer.el);

  const field = document.createElement('div');
  field.className = 'field'; field.style.marginTop = '14px';
  const label = document.createElement('label');
  label.textContent = 'Nhận xét cho ảnh ' + (pi + 1) + ' (được in ngay dưới ảnh)';
  field.appendChild(label);
  const ta = document.createElement('textarea');
  ta.rows = 3; ta.maxLength = 1000; ta.value = page.comment;
  ta.placeholder = 'Ví dụ: câu b thiếu bước rút gọn, xem lại đơn vị đo…';
  ta.oninput = ()=>{ page.comment = ta.value; };
  field.appendChild(ta);
  root.appendChild(field);

  const nav = document.createElement('div');
  nav.className = 'eg-nav';
  if(pi > 0){
    const prev = document.createElement('button');
    prev.type = 'button'; prev.className = 'save-btn secondary-btn';
    prev.textContent = '← Ảnh ' + pi;
    prev.onclick = ()=> egGoto(pi - 1);
    nav.appendChild(prev);
  }
  const next = document.createElement('button');
  next.type = 'button'; next.className = 'save-btn';
  next.textContent = pi < n - 1 ? ('Ảnh ' + (pi + 2) + ' →') : 'Tổng kết →';
  next.onclick = ()=> egGoto(pi + 1);
  nav.appendChild(next);
  root.appendChild(nav);

  return root;
}

/* ---- bước cuối: tổng kết, chọn Đạt/Chưa đạt, nhận xét chung, lưu ---- */
function egBuildSummary(g){
  const n = g.submittedImages.length;
  const root = document.createElement('div');

  if(n === 0){
    const none = document.createElement('div');
    none.className = 'tr-sub'; none.style.marginBottom = '16px';
    none.textContent = 'Học sinh chưa nộp ảnh nào cho câu này.';
    root.appendChild(none);
  } else {
    const list = document.createElement('div');
    list.className = 'eg-summary-list';
    g.pages.forEach((p, i)=>{
      const parts = [];
      if(p.strokes.length) parts.push(p.strokes.length + ' nét vẽ');
      if((p.comment || '').trim()) parts.push('có nhận xét');
      if(p.rot) parts.push('đã xoay');
      const row = document.createElement('button');
      row.type = 'button'; row.className = 'eg-summary-row';
      const t = document.createElement('span'); t.textContent = 'Ảnh ' + (i + 1);
      const s = document.createElement('span'); s.className = 'tr-sub'; s.textContent = parts.length ? parts.join(' · ') : 'chưa đánh dấu gì';
      row.appendChild(t); row.appendChild(s);
      row.onclick = ()=> egGoto(i);
      list.appendChild(row);
    });
    root.appendChild(list);
  }

  const statusField = document.createElement('div');
  statusField.className = 'field';
  statusField.innerHTML = `<label>Kết quả</label>`;
  const statusRow = document.createElement('div');
  statusRow.style.display = 'flex'; statusRow.style.gap = '8px';
  [['pass','✓ Đạt','var(--teal)'],['fail','✕ Chưa đạt','var(--coral)']].forEach(([val,label,color])=>{
    const b = document.createElement('button');
    b.type='button'; b.textContent=label;
    b.style.flex='1'; b.style.padding='11px'; b.style.borderRadius='10px'; b.style.fontSize='14px'; b.style.fontWeight='700';
    b.style.border = g.status===val ? `1px solid ${color}` : '1px solid var(--line)';
    b.style.background = g.status===val ? color : 'var(--bg-elev)';
    b.style.color = g.status===val ? 'var(--bg)' : 'var(--white)';
    b.onclick = ()=>{ g.status = val; render(); };
    statusRow.appendChild(b);
  });
  statusField.appendChild(statusRow);
  root.appendChild(statusField);

  const noteField = document.createElement('div');
  noteField.className = 'field';
  noteField.innerHTML = `<label>Nhận xét chung cho cả bài (không bắt buộc)</label>`;
  const noteArea = document.createElement('textarea');
  noteArea.rows = 3; noteArea.value = g.note; noteArea.placeholder = 'Ví dụ: trình bày sạch đẹp, cần chú ý đơn vị đo…';
  noteArea.style.width='100%'; noteArea.style.boxSizing='border-box'; noteArea.style.background='var(--bg-elev)'; noteArea.style.border='1px solid var(--line)';
  noteArea.style.color='var(--white)'; noteArea.style.borderRadius='9px'; noteArea.style.padding='10px 11px'; noteArea.style.fontSize='14px';
  noteArea.oninput = ()=>{ g.note = noteArea.value; };
  noteField.appendChild(noteArea);
  root.appendChild(noteField);

  const nav = document.createElement('div');
  nav.className = 'eg-nav';
  if(n > 0){
    const prev = document.createElement('button');
    prev.type = 'button'; prev.className = 'save-btn secondary-btn';
    prev.textContent = '← Ảnh ' + n; prev.disabled = g.busy;
    prev.onclick = ()=> egGoto(n - 1);
    nav.appendChild(prev);
  }
  const saveBtn = document.createElement('button');
  saveBtn.type = 'button'; saveBtn.className = 'save-btn';
  saveBtn.textContent = g.busy ? 'Đang lưu…' : 'Lưu kết quả chấm';
  saveBtn.disabled = g.busy;
  saveBtn.onclick = ()=> saveEssayGrade();
  nav.appendChild(saveBtn);
  root.appendChild(nav);

  return root;
}

function renderEssayGrade(){
  const g = essayGradeOpen;
  const n = g.submittedImages.length;
  if(g.step > n) g.step = n;
  if(g.step < 0) g.step = 0;

  const wrap = document.createElement('div');
  wrap.style.display = 'contents';

  const header = document.createElement('header');
  header.className = 'topbar';
  header.innerHTML = `<h1 class="display" style="font-size:18px;">Chấm bài tự luận</h1>`;
  wrap.appendChild(header);

  const main = document.createElement('main');
  const backLink = document.createElement('button');
  backLink.className = 'back-link';
  backLink.textContent = '← Quay lại';
  backLink.style.marginBottom = '14px';
  backLink.disabled = g.busy;
  backLink.onclick = ()=>{
    if(g.busy) return;
    const hasWork = g.pages.some(egPageTouched);
    if(hasWork && !confirm('Thoát và bỏ các nét vẽ/nhận xét chưa lưu?')) return;
    essayGradeOpen = null; render();
  };
  main.appendChild(backLink);

  const promptEl = document.createElement('div');
  promptEl.className = 'qcard-prompt'; promptEl.style.marginBottom = '4px';
  promptEl.textContent = g.prompt;
  main.appendChild(promptEl);
  if(g.rubric){
    const rubricEl = document.createElement('div');
    rubricEl.className = 'tr-sub'; rubricEl.style.marginBottom = '14px'; rubricEl.style.fontStyle = 'italic';
    rubricEl.textContent = 'Yêu cầu: ' + g.rubric;
    main.appendChild(rubricEl);
  }

  main.appendChild(egBuildStepper(g));
  main.appendChild(g.step === n ? egBuildSummary(g) : egBuildPageStep(g, g.step));

  wrap.appendChild(main);
  return wrap;
}

/* ---- xuất 1 ảnh đã chấm: ảnh (đã xoay) + nét vẽ + dải nhận xét in ngay dưới ảnh ---- */
const EG_FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

function egWrapText(ctx, text, maxW){
  const lines = [];
  const measure = (s)=> ctx.measureText(s).width;
  text.normalize('NFC').split(/\r?\n/).forEach((par)=>{
    if(!par.trim()){ lines.push(''); return; }
    let line = '';
    par.split(/\s+/).filter(Boolean).forEach((word)=>{
      const test = line ? line + ' ' + word : word;
      if(measure(test) <= maxW){ line = test; return; }
      if(line) lines.push(line);
      if(measure(word) <= maxW){ line = word; return; }
      // từ dài hơn cả 1 dòng → bẻ theo ký tự
      let chunk = '';
      for(const ch of word){
        if(chunk && measure(chunk + ch) > maxW){ lines.push(chunk); chunk = ch; }
        else chunk += ch;
      }
      line = chunk;
    });
    lines.push(line);
  });
  return lines;
}

function egExportPage(img, page){
  if(!(img.complete && img.naturalWidth)) throw new Error('Không đọc được 1 trong các ảnh bài làm');
  const sz = egCanvasSize(img, page.rot);
  const text = (page.comment || '').trim();

  let lines = [], fs = 0, pad = 0, lh = 0, band = 0;
  if(text){
    fs = Math.max(20, Math.round(sz.w / 32));
    pad = Math.round(fs * 0.7);
    lh = Math.round(fs * 1.35);
    const m = document.createElement('canvas').getContext('2d');
    m.font = fs + 'px ' + EG_FONT;
    lines = egWrapText(m, text, sz.w - pad * 2);
    band = pad * 2 + lh * (lines.length + 1);      // +1 dòng tiêu đề "Nhận xét của giáo viên"
  }

  const out = document.createElement('canvas');
  out.width = sz.w; out.height = sz.h + band;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, out.width, out.height);
  egPaint(ctx, img, page);

  if(text){
    ctx.fillStyle = '#fffaf0'; ctx.fillRect(0, sz.h, sz.w, band);
    ctx.fillStyle = '#d92d20'; ctx.fillRect(0, sz.h, sz.w, Math.max(2, Math.round(fs / 10)));
    ctx.textBaseline = 'top';
    ctx.font = '700 ' + fs + 'px ' + EG_FONT;
    ctx.fillText('Nhận xét của giáo viên', pad, sz.h + pad);
    ctx.font = fs + 'px ' + EG_FONT;
    ctx.fillStyle = '#1f1b16';
    lines.forEach((ln, i)=> ctx.fillText(ln, pad, sz.h + pad + lh * (i + 1)));
  }
  return out.toDataURL('image/jpeg', 0.85);
}

async function saveEssayGrade(){
  const g = essayGradeOpen;
  if(!g || g.busy) return;
  g.busy = true; render();
  try{
    const gradedImages = [];
    for(let i = 0; i < g.submittedImages.length; i++){
      const img = egImageOf(g, i);
      if(!(img.complete && img.naturalWidth)){
        await new Promise((res)=>{ img.onload = res; img.onerror = res; });
      }
      gradedImages.push(egExportPage(img, g.pages[i]));
      await new Promise((r)=> setTimeout(r, 0));   // nhường luồng cho giao diện giữa các ảnh
    }
    const res = await authorizedRequest('/tests/essay/grade', {
      testId: submissionDetailOpen.testId, studentId: submissionDetailOpen.studentId,
      questionId: g.questionId, status: g.status, gradedImages, note: g.note
    });
    const target = (submissionDetailOpen.detail||[]).find(d=>d.questionId===g.questionId);
    const wasPending = !!target && target.status === 'pending';
    if(target){ target.status = res.status; target.gradedImages = res.gradedImages; target.note = res.note; }
    const listRow = TEST_SUBMISSIONS.find(s=>s.studentId===submissionDetailOpen.studentId);
    if(wasPending && listRow && listRow.essayPendingCount>0) listRow.essayPendingCount--;
    essayGradeOpen = null;
    toast('Đã lưu kết quả chấm ✓');
  }catch(e){
    g.busy = false;
    toast('Lỗi: ' + (e.message||'Lưu chấm bài thất bại'));
  }
  render();
}

/* 20-danh-sach-bai-kiem-tra.js — Học sinh: danh sách bài kiểm tra được giao, mở chi tiết 1 bài, xem lại kết quả cũ, và trang xem lại toàn bộ bài làm đã nộp
   (Phần 4841-5499 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

/* ---- làm bài kiểm tra (học sinh) ---- */
function openStudentTestList(classroom){
  studentTestListClassroom = {
    id: classroom.id,
    name: classroom.name,
    teacherName: classroom.teacherName,
    teacherEmail: classroom.teacherEmail
  };
  studentTestError = '';
  studentTests = [];
  studentTestsLoading = true;
  render();
  authorizedGet('/tests/student/list?classroomId=' + encodeURIComponent(classroom.id))
    .then(res=>{ studentTests = res.tests || []; })
    .catch(e=>{ studentTestError = e.message || 'Lỗi tải bài kiểm tra'; })
    .finally(()=>{ studentTestsLoading = false; render(); });
}

function closeStudentTestList(){
  studentTestListClassroom = null;
  studentTestDetailOpen = null;
  testReviewOpen = false;
  takeTestOpen = null;
  stopTakeTestCountdown();
  render();
}

async function openStudentTestDetail(testId){
  try{
    const detail = await authorizedGet('/tests/student/get?testId=' + encodeURIComponent(testId));
    studentTestDetailOpen = detail;
    testReviewOpen = false;
  }catch(e){
    toast('Lỗi: ' + (e.message||''));
  }
  render();
}

async function viewPastResult(){
  try{
    const res = await authorizedGet('/tests/student/result?testId=' + encodeURIComponent(studentTestDetailOpen.id));
    studentTestDetailOpen.resultDetail = res.detail;
    testReviewOpen = true;
  }catch(e){
    toast('Lỗi: ' + (e.message||''));
  }
  render();
}

function startTakeTest(){
  let questions = studentTestDetailOpen.questions;
  if(studentTestDetailOpen.testType === 'essay' && questions.length === 0){
    // Bài tự luận không có câu hỏi cụ thể nào — cho học sinh 1 khung nộp
    // ảnh chung cho cả bài, giống nộp 1 bài làm duy nhất kiểu Azota.
    questions = [{ id: '__general__', type: 'essay', prompt: 'Bài làm của bạn', rubric: '' }];
  }
  takeTestOpen = {
    id: studentTestDetailOpen.id, title: studentTestDetailOpen.title, questions,
    testType: studentTestDetailOpen.testType,
    attachmentName: studentTestDetailOpen.attachmentName, attachmentMime: studentTestDetailOpen.attachmentMime, attachmentData: studentTestDetailOpen.attachmentData,
    timeLimitMinutes: studentTestDetailOpen.timeLimitMinutes || null,
  };
  takeTestAnswers = {};
  questions.forEach(q=>{ if(q.type==='essay') takeTestAnswers[q.id] = []; });
  testReviewOpen = false;
  takeTestLocked = false;
  if(takeTestOpen.timeLimitMinutes){
    takeTestDeadline = Date.now() + takeTestOpen.timeLimitMinutes * 60000;
    startTakeTestCountdown();
  } else {
    takeTestDeadline = null;
  }
  render();
}

// Returns true on success. Deliberately avoids calling render() while the
// request is in flight — the confirm dialog manages its own button state
// directly so the question list underneath is never torn down/rescrolled.
async function submitTest(){
  try{
    const answers = Object.keys(takeTestAnswers).map(qId => ({ questionId: qId, answer: takeTestAnswers[qId] }));
    const res = await authorizedRequest('/tests/submit', { testId: takeTestOpen.id, answers });
    studentTestDetailOpen.mySubmission = { score: res.score, total: res.total, attemptCount: res.attemptCount, submittedAt: res.submittedAt };
    studentTestDetailOpen.canAttempt = studentTestDetailOpen.maxAttempts === null && !studentTestDetailOpen.isExpired;
    studentTestDetailOpen.resultDetail = res.detail;
    testReviewOpen = false;
    const idx = studentTests.findIndex(t=>t.id===takeTestOpen.id);
    if(idx>=0) studentTests[idx].mySubmission = studentTestDetailOpen.mySubmission;
    const wasEssay = takeTestOpen.testType === 'essay';
    stopTakeTestCountdown();
    takeTestOpen = null;
    toast(wasEssay ? 'Đã nộp bài ✓ Chờ giáo viên chấm' : 'Đã nộp bài ✓ Điểm: ' + res.score + '/' + res.total);
    render();
    return true;
  }catch(e){
    toast('Lỗi: ' + (e.message || 'Nộp bài thất bại'));
    return false;
  }
}

// Shared 3-band coloring so the test list, result ring, and review page
// all agree on what counts as "good" — teal ≥80%, amber ≥50%, coral below.
function scoreTier(pct){
  if(pct>=0.8) return { color:'var(--teal)', icon:'★', verdict:'Xuất sắc! 🎉' };
  if(pct>=0.5) return { color:'var(--amber)', icon:'◐', verdict:'Khá tốt, cố thêm chút nữa' };
  return { color:'var(--coral)', icon:'!', verdict:'Cần ôn lại phần này' };
}

// One test card for the student-facing list. `done` picks the visual
// treatment (open/red "chưa thi" vs. completed/scored) so the same builder
// serves both the "chưa hoàn thành" and "đã hoàn thành" sections below.
function buildStudentTestCard(t, teacherLabel){
  const card = document.createElement('div');
  card.className = 'srs-test-card' + (t.mySubmission ? ' is-done' : '') + (t.isExpired && !t.mySubmission ? ' is-expired' : '');
  card.onclick = ()=> openStudentTestDetail(t.id);

  const attemptPill = t.maxAttempts === 1
    ? '<span class="stc-pill">🔒 Chỉ 1 lần</span>'
    : '<span class="stc-pill">🔁 Không giới hạn</span>';

  const deadlinePill = !t.deadlineAt
    ? '<span class="stc-pill">🚩 Không thời hạn</span>'
    : t.isExpired
      ? '<span class="stc-pill stc-pill-danger">⏰ Đã hết hạn</span>'
      : `<span class="stc-pill">⏰ Hạn: ${escapeHtml(formatDeadline(t.deadlineAt))}</span>`;

  const attachmentPill = t.hasAttachment ? '<span class="stc-pill">📎 Có đề bài</span>' : '';
  const typePill = t.testType==='essay' ? '<span class="stc-pill">✍️ Tự luận</span>' : '';

  let statusHtml, scorePillHtml = '';
  if(t.mySubmission && t.testType==='essay'){
    const es = t.mySubmission.essay;
    if(es && es.verdict==='pass'){
      statusHtml = `<span class="stc-status" style="color:var(--teal);">Trạng thái: Đạt</span>`;
      scorePillHtml = `<span class="stc-pill" style="color:var(--teal); border-color:var(--teal);">✓ Đạt</span>`;
    } else if(es && es.verdict==='fail'){
      statusHtml = `<span class="stc-status" style="color:var(--coral);">Trạng thái: Chưa đạt</span>`;
      scorePillHtml = `<span class="stc-pill" style="color:var(--coral); border-color:var(--coral);">✕ Chưa đạt</span>`;
    } else if(es && es.gradedCount>0){
      statusHtml = `<span class="stc-status" style="color:var(--amber);">Trạng thái: đã chấm ${es.gradedCount}/${es.totalCount} câu</span>`;
      scorePillHtml = `<span class="stc-pill" style="color:var(--amber); border-color:var(--amber);">⏳ ${es.gradedCount}/${es.totalCount} đã chấm</span>`;
    } else {
      statusHtml = `<span class="stc-status" style="color:var(--teal);">Trạng thái: đã nộp, chờ chấm</span>`;
      scorePillHtml = `<span class="stc-pill" style="color:var(--teal); border-color:var(--teal);">✓ Đã nộp bài</span>`;
    }
  } else if(t.mySubmission){
    const pct = t.mySubmission.total>0 ? (t.mySubmission.score/t.mySubmission.total) : 0;
    const tier = scoreTier(pct);
    statusHtml = `<span class="stc-status" style="color:${tier.color};">Trạng thái: đã thi</span>`;
    scorePillHtml = `<span class="stc-pill" style="color:${tier.color}; border-color:${tier.color};">${tier.icon} ${t.mySubmission.score}/${t.mySubmission.total} điểm</span>`;
  } else if(t.isExpired){
    statusHtml = `<span class="stc-status stc-status-pending">Trạng thái: chưa thi · đã hết hạn</span>`;
  } else {
    statusHtml = `<span class="stc-status stc-status-pending">Trạng thái: chưa thi</span>`;
  }

  card.innerHTML = `
    <div class="stc-pillrow">${typePill}${deadlinePill}${attemptPill}${attachmentPill}${scorePillHtml}</div>
    <div class="stc-teacher"><span class="stc-avatar">${escapeHtml(initialsOf({name:teacherLabel}))}</span>${escapeHtml(teacherLabel)}</div>
    <div class="stc-title">${escapeHtml(t.title)}</div>
    ${statusHtml}
    <div class="stc-meta">${(t.testType==='essay' && t.questionCount===0) ? '📷 Nộp ảnh bài làm' : '📄 '+t.questionCount+' câu'}${t.mySubmission && t.mySubmission.attemptCount>1 ? ' · 🔁 Đã làm '+t.mySubmission.attemptCount+' lần' : ''}</div>
  `;
  return card;
}

function renderStudentTestList(){
  const wrap = document.createElement('div');
  wrap.style.display = 'contents';

  const header = document.createElement('header');
  header.className = 'topbar';
  header.innerHTML = `<h1 class="display">Bài kiểm tra</h1>`;
  wrap.appendChild(header);

  const main = document.createElement('main');
  const backLink = document.createElement('button');
  backLink.className = 'back-link';
  backLink.textContent = '← Lớp học';
  backLink.style.marginBottom = '14px';
  backLink.onclick = closeStudentTestList;
  main.appendChild(backLink);

  const subheading = document.createElement('div');
  subheading.className = 'display';
  subheading.style.fontSize = '19px'; subheading.style.fontWeight = '700'; subheading.style.marginBottom = '16px';
  subheading.textContent = studentTestListClassroom.name;
  main.appendChild(subheading);

  if(studentTestError){
    const errBox = document.createElement('div');
    errBox.style.color='var(--coral)'; errBox.style.fontSize='12px'; errBox.style.margin='0 0 10px';
    errBox.textContent = studentTestError;
    main.appendChild(errBox);
  }

  if(studentTestsLoading){
    const l = document.createElement('div'); l.className='tr-sub'; l.textContent='Đang tải…';
    main.appendChild(l);
  } else if(studentTests.length===0){
    const e = document.createElement('div'); e.className='tr-sub'; e.textContent='Giáo viên chưa giao bài kiểm tra nào cho lớp này.';
    main.appendChild(e);
  } else {
    const teacherLabel = personLabel({name: studentTestListClassroom.teacherName, email: studentTestListClassroom.teacherEmail});
    const pending = studentTests.filter(t=>!t.mySubmission);
    const done = studentTests.filter(t=>t.mySubmission);

    const pendingHead = document.createElement('div');
    pendingHead.className = 'stc-section-title';
    pendingHead.textContent = `Đề thi chưa hoàn thành (${pending.length})`;
    main.appendChild(pendingHead);
    if(pending.length===0){
      const e = document.createElement('div'); e.className='tr-sub'; e.style.marginBottom='18px';
      e.textContent = 'Bạn đã hoàn thành hết bài được giao 🎉';
      main.appendChild(e);
    } else {
      pending.forEach(t=> main.appendChild(buildStudentTestCard(t, teacherLabel)));
    }

    const doneHead = document.createElement('div');
    doneHead.className = 'stc-section-title';
    doneHead.style.marginTop = '22px';
    doneHead.textContent = `Đề thi đã hoàn thành (${done.length})`;
    main.appendChild(doneHead);
    if(done.length===0){
      const e = document.createElement('div'); e.className='tr-sub';
      e.textContent = 'Chưa có đề nào bạn hoàn thành.';
      main.appendChild(e);
    } else {
      done.forEach(t=> main.appendChild(buildStudentTestCard(t, teacherLabel)));
    }
  }

  wrap.appendChild(main);
  return wrap;
}

function renderStudentTestDetail(){
  const wrap = document.createElement('div');
  wrap.style.display = 'contents';
  const t = studentTestDetailOpen;

  const header = document.createElement('header');
  header.className = 'topbar';
  header.innerHTML = `<h1 class="display">Bài kiểm tra</h1>`;
  wrap.appendChild(header);

  const main = document.createElement('main');
  const backLink = document.createElement('button');
  backLink.className = 'back-link';
  backLink.textContent = '← ' + studentTestListClassroom.name;
  backLink.style.marginBottom = '14px';
  backLink.onclick = ()=>{ studentTestDetailOpen = null; render(); };
  main.appendChild(backLink);

  const titleEl = document.createElement('div');
  titleEl.className = 'display';
  titleEl.style.fontSize = '19px'; titleEl.style.fontWeight = '700'; titleEl.style.marginBottom = '4px';
  titleEl.textContent = t.title;
  main.appendChild(titleEl);

  const metaEl = document.createElement('div');
  metaEl.className = 'tr-sub';
  metaEl.style.marginBottom = '6px';
  const questionCountLabel = (t.testType==='essay' && t.questions.length===0)
    ? 'Nộp ảnh bài làm' : t.questions.length + ' câu hỏi';
  metaEl.textContent = questionCountLabel + ' · ' + (t.maxAttempts===1 ? 'Chỉ làm 1 lần' : 'Được làm lại nhiều lần');
  main.appendChild(metaEl);
  const deadlineEl = document.createElement('div');
  deadlineEl.className = 'tr-sub';
  deadlineEl.style.marginBottom = '20px';
  if(t.deadlineAt){
    deadlineEl.innerHTML = t.isExpired
      ? `<span style="color:var(--coral); font-weight:600;">⏰ Đã hết hạn lúc ${formatDeadline(t.deadlineAt)}</span>`
      : `⏰ Hạn chót: ${formatDeadline(t.deadlineAt)}`;
  } else {
    deadlineEl.textContent = '⏰ Không giới hạn thời hạn';
  }
  main.appendChild(deadlineEl);

  if(t.attachmentName){
    const attachCard = document.createElement('div');
    attachCard.style.cssText = 'display:flex; align-items:center; gap:10px; background:var(--bg-elev); border:1px solid var(--line); border-radius:12px; padding:12px; margin-bottom:16px; flex-wrap:wrap;';
    const attachMime = t.attachmentMime || '';
    const isPdf = attachMime.includes('pdf');
    const isImage = attachMime.startsWith('image/');
    const iconHtml = isImage
      ? `<img src="${t.attachmentData}" style="width:40px;height:40px;object-fit:cover;border-radius:8px;">`
      : `<div style="font-size:22px;">${isPdf ? '📕' : '📄'}</div>`;
    const attachHintText = t.testType==='essay'
      ? 'Xem đề, làm ra giấy, rồi chụp ảnh bài làm để nộp ở từng câu bên dưới.'
      : 'Xem hoặc tải đề về làm trước, rồi quay lại nộp phần trắc nghiệm bên dưới.';
    attachCard.innerHTML = `
      ${iconHtml}
      <div style="flex:1; min-width:120px;">
        <div style="font-size:13px; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(t.attachmentName)}</div>
        <div class="tr-sub" style="margin-top:1px;">${attachHintText}</div>
      </div>
    `;
    const btnGroup = document.createElement('div');
    btnGroup.style.cssText = 'display:flex; gap:8px; flex-shrink:0; margin-left:auto;';

    const viewBtn = document.createElement('button');
    viewBtn.type = 'button';
    viewBtn.textContent = '👁 Xem đề';
    viewBtn.style.cssText = 'font-size:12.5px; font-weight:700; border:none; color:var(--bg); background:var(--teal); padding:8px 12px; border-radius:9px; white-space:nowrap; cursor:pointer;';
    viewBtn.onclick = ()=> openFilePreview({ name: t.attachmentName, mime: t.attachmentMime, dataUrl: t.attachmentData });
    btnGroup.appendChild(viewBtn);

    const dlBtn = document.createElement('a');
    dlBtn.href = t.attachmentData;
    dlBtn.download = t.attachmentName;
    dlBtn.textContent = '⬇';
    dlBtn.title = 'Tải xuống';
    dlBtn.style.cssText = 'font-size:14px; font-weight:700; text-decoration:none; color:var(--white); background:var(--bg); border:1px solid var(--line); padding:8px 11px; border-radius:9px; white-space:nowrap;';
    btnGroup.appendChild(dlBtn);

    attachCard.appendChild(btnGroup);
    main.appendChild(attachCard);
  }

  if(t.mySubmission && t.testType==='essay'){
    // Bài tự luận không có điểm số — hiện trạng thái Đạt/Chưa đạt/chờ
    // chấm dựa trên kết quả chấm thật (t.mySubmission.essay), thay vì
    // luôn hiện "chờ chấm" một cách tĩnh.
    const es = t.mySubmission.essay;
    let verdictText, verdictColor, subText;
    if(es && es.verdict==='pass'){
      verdictText = '✓ Đạt'; verdictColor = 'var(--teal)'; subText = 'Giáo viên đã chấm xong bài này.';
    } else if(es && es.verdict==='fail'){
      verdictText = '✕ Chưa đạt'; verdictColor = 'var(--coral)'; subText = 'Giáo viên đã chấm xong bài này.';
    } else if(es && es.gradedCount>0){
      verdictText = '⏳ Đã chấm ' + es.gradedCount + '/' + es.totalCount + ' câu'; verdictColor = 'var(--amber)';
      subText = 'Còn ' + es.pendingCount + ' câu chưa chấm.';
    } else {
      verdictText = '✓ Đã nộp bài'; verdictColor = 'var(--teal)'; subText = 'Chờ giáo viên chấm bài';
    }
    const submittedBox = document.createElement('div');
    submittedBox.className = 'score-result-card';
    submittedBox.innerHTML = `
      <div class="score-verdict" style="color:${verdictColor};">${verdictText}</div>
      <div class="tr-sub">${t.mySubmission.attemptCount>1 ? 'Lần nộp gần nhất · Đã làm '+t.mySubmission.attemptCount+' lần' : subText}</div>
    `;
    main.appendChild(submittedBox);

    const detailBtn = document.createElement('button');
    detailBtn.className = 'save-btn secondary-btn';
    detailBtn.textContent = '📋 Xem lại bài làm';
    detailBtn.onclick = ()=>{
      if(t.resultDetail){ testReviewOpen = true; render(); }
      else { viewPastResult(); }
    };
    main.appendChild(detailBtn);
  } else if(t.mySubmission){
    const pct = t.mySubmission.total>0 ? (t.mySubmission.score/t.mySubmission.total) : 0;
    const pctInt = Math.round(pct*100);
    const tier = scoreTier(pct);
    const R = 52, C = 2*Math.PI*R;
    const targetOffset = (C * (1-pct)).toFixed(1);

    const scoreBox = document.createElement('div');
    scoreBox.className = 'score-result-card';
    scoreBox.innerHTML = `
      <div class="score-ring-wrap">
        <svg viewBox="0 0 120 120" class="score-ring">
          <circle cx="60" cy="60" r="${R}" class="score-ring-bg"></circle>
          <circle cx="60" cy="60" r="${R}" class="score-ring-fg" style="stroke:${tier.color}; stroke-dasharray:${C.toFixed(1)}; stroke-dashoffset:${C.toFixed(1)};"></circle>
        </svg>
        <div class="score-ring-center">
          <div class="score-ring-num display">${t.mySubmission.score}/${t.mySubmission.total}</div>
          <div class="score-ring-pct mono">${pctInt}%</div>
        </div>
      </div>
      <div class="score-verdict" style="color:${tier.color};">${tier.verdict}</div>
      <div class="tr-sub">${t.mySubmission.attemptCount>1 ? 'Điểm lần gần nhất · Đã làm '+t.mySubmission.attemptCount+' lần' : 'Điểm của bạn'}</div>
    `;
    main.appendChild(scoreBox);
    // Animate the ring filling in from empty, one frame after mount so the
    // browser has painted the empty state first (otherwise it would just
    // appear already-full with no motion).
    requestAnimationFrame(()=>{
      requestAnimationFrame(()=>{
        const fg = scoreBox.querySelector('.score-ring-fg');
        if(fg) fg.style.strokeDashoffset = targetOffset;
      });
    });

    const detailBtn = document.createElement('button');
    detailBtn.className = 'save-btn secondary-btn';
    detailBtn.textContent = '📋 Xem lại bài làm';
    detailBtn.onclick = ()=>{
      if(t.resultDetail){ testReviewOpen = true; render(); }
      else { viewPastResult(); }
    };
    main.appendChild(detailBtn);
  }

  if(t.canAttempt){
    const startBtn = document.createElement('button');
    startBtn.className = 'save-btn';
    startBtn.textContent = t.mySubmission ? '🔄 Làm lại' : '▶ Bắt đầu làm bài';
    startBtn.onclick = startTakeTest;
    main.appendChild(startBtn);
  } else if(t.mySubmission){
    const note = document.createElement('div');
    note.className = 'tr-sub';
    note.style.textAlign = 'center';
    note.textContent = t.isExpired ? 'Bài đã hết hạn, không thể làm lại.' : 'Bài này chỉ được làm 1 lần.';
    main.appendChild(note);
  } else if(t.isExpired){
    const note = document.createElement('div');
    note.className = 'tr-sub';
    note.style.textAlign = 'center';
    note.style.color = 'var(--coral)';
    note.textContent = 'Bài đã hết hạn, không thể bắt đầu làm bài.';
    main.appendChild(note);
  }

  wrap.appendChild(main);
  return wrap;
}

function renderTestReview(){
  const wrap = document.createElement('div');
  wrap.style.display = 'contents';
  const t = studentTestDetailOpen;

  const header = document.createElement('header');
  header.className = 'topbar';
  header.innerHTML = `<h1 class="display" style="font-size:18px;">Xem lại bài làm</h1>`;
  wrap.appendChild(header);

  const main = document.createElement('main');
  const backLink = document.createElement('button');
  backLink.className = 'back-link';
  backLink.textContent = '← Kết quả';
  backLink.style.marginBottom = '14px';
  backLink.onclick = ()=>{ testReviewOpen = false; render(); };
  main.appendChild(backLink);

  if(t.mySubmission && t.testType !== 'essay'){
    const pct = t.mySubmission.total>0 ? (t.mySubmission.score/t.mySubmission.total) : 0;
    const tier = scoreTier(pct);
    const summary = document.createElement('div');
    summary.className = 'review-summary-bar';
    summary.innerHTML = `
      <div class="test-title" style="margin:0; white-space:normal;">${escapeHtml(t.title)}</div>
      <div class="mono" style="font-size:15px; font-weight:700; color:${tier.color}; flex-shrink:0;">${tier.icon} ${t.mySubmission.score}/${t.mySubmission.total}</div>
    `;
    main.appendChild(summary);
  } else if(t.mySubmission){
    const summary = document.createElement('div');
    summary.className = 'review-summary-bar';
    summary.innerHTML = `<div class="test-title" style="margin:0; white-space:normal;">${escapeHtml(t.title)}</div>`;
    main.appendChild(summary);
  }

  (t.resultDetail||[]).forEach((d,i)=>{
    const qcard = document.createElement('div');
    qcard.className = 'qcard';

    let qCorrect;
    if(d.type==='mcq') qCorrect = d.yourAnswer === d.correctAnswer;
    else if(d.type==='true_false') qCorrect = (d.correctCount||0) === (d.items||[]).length;
    else if(d.type==='essay') qCorrect = null;
    else qCorrect = !!d.isCorrect;

    const promptEl = document.createElement('div');
    promptEl.className = 'qcard-prompt';
    const dotHtml = d.type==='essay' ? '' : `<span class="q-result-dot ${qCorrect?'correct':'wrong'}">${qCorrect?'✓':'✕'}</span>`;
    promptEl.innerHTML = `${dotHtml}Câu ${i+1}: ${escapeHtml(d.prompt)}`;
    qcard.appendChild(promptEl);

    if(d.imageData){
      const img = document.createElement('img');
      img.src = d.imageData;
      img.style.maxWidth='100%'; img.style.maxHeight='200px'; img.style.borderRadius='10px'; img.style.display='block'; img.style.marginBottom='12px';
      qcard.appendChild(img);
    }

    if(d.type === 'essay'){
      const statusLabel = { pending:'⏳ Chờ chấm', pass:'✓ Đạt', fail:'✕ Chưa đạt' };
      const badge = document.createElement('div');
      badge.className = 'essay-status-badge ' + d.status;
      badge.textContent = statusLabel[d.status] || 'Chờ chấm';
      badge.style.marginBottom = '10px';
      qcard.appendChild(badge);

      const imagesToShow = (d.gradedImages && d.gradedImages.length) ? d.gradedImages : (d.submittedImages||[]);
      if(imagesToShow.length){
        const grid = document.createElement('div');
        grid.className = 'essay-photo-grid';
        imagesToShow.forEach((src,pi)=>{
          const thumb = document.createElement('div');
          thumb.className = 'essay-photo-thumb'; thumb.style.width='96px'; thumb.style.height='96px';
          const img = document.createElement('img'); img.src = src;
          img.onclick = ()=> openImageLightbox(imagesToShow, pi);
          thumb.appendChild(img);
          grid.appendChild(thumb);
        });
        qcard.appendChild(grid);
      } else {
        const noPhoto = document.createElement('div'); noPhoto.className='tr-sub'; noPhoto.textContent='Chưa nộp ảnh nào.';
        qcard.appendChild(noPhoto);
      }
      if(d.note){
        const noteBox = document.createElement('div');
        noteBox.className = 'tr-sub'; noteBox.style.marginTop='10px'; noteBox.style.fontStyle='italic';
        noteBox.textContent = 'Nhận xét của giáo viên: ' + d.note;
        qcard.appendChild(noteBox);
      }
    } else if(d.type === 'mcq' && Array.isArray(d.options)){
      d.options.forEach((opt,oi)=>{
        const isPicked = opt === d.yourAnswer;
        const isCorrectOpt = opt === d.correctAnswer;
        const row = document.createElement('div');
        row.className = 'opt-row readonly' + (isCorrectOpt ? ' correct' : (isPicked ? ' wrong' : ''));
        let tagHtml = '';
        if(isCorrectOpt && isPicked) tagHtml = '<span class="opt-tag correct">✓ Bạn chọn — Đúng</span>';
        else if(isCorrectOpt) tagHtml = '<span class="opt-tag correct">✓ Đáp án đúng</span>';
        else if(isPicked) tagHtml = '<span class="opt-tag picked">✕ Bạn đã chọn</span>';
        row.innerHTML = `<div class="opt-badge${isCorrectOpt?' correct':(isPicked?' wrong':'')}">${String.fromCharCode(65+oi)}</div><div class="opt-text">${escapeHtml(opt)}</div>${tagHtml}`;
        qcard.appendChild(row);
      });
    } else if(d.type === 'true_false' && Array.isArray(d.items)){
      d.items.forEach((it,ii)=>{
        const itemBox = document.createElement('div');
        itemBox.className = 'tf-item';
        const itemLabel = document.createElement('div');
        itemLabel.className = 'tf-item-label';
        itemLabel.innerHTML = `${String.fromCharCode(97+ii)}) ${escapeHtml(it.text)}`;
        itemBox.appendChild(itemLabel);
        const optWrap = document.createElement('div');
        optWrap.className = 'tf-optwrap';
        [[true,'Đ','Đúng'],[false,'S','Sai']].forEach(([val,letter,label])=>{
          const isPicked = it.yourAnswer === val;
          const isCorrectOpt = it.correctAnswer === val;
          const row = document.createElement('div');
          row.className = 'opt-row readonly' + (isCorrectOpt ? ' correct' : (isPicked ? ' wrong' : ''));
          row.innerHTML = `<div class="opt-badge${isCorrectOpt?' correct':(isPicked?' wrong':'')}">${letter}</div><div class="opt-text">${label}</div>`;
          optWrap.appendChild(row);
        });
        itemBox.appendChild(optWrap);
        qcard.appendChild(itemBox);
      });
      const ptsRow = document.createElement('div');
      ptsRow.className = 'tr-sub';
      ptsRow.style.marginTop = '4px'; ptsRow.style.fontWeight = '600';
      const ptsStr = (Math.round((d.earnedPoints||0)*100)/100).toString().replace('.', ',');
      ptsRow.textContent = `Đúng ${d.correctCount||0}/4 ý — ${ptsStr} điểm`;
      qcard.appendChild(ptsRow);
    } else {
      const yourBox = document.createElement('div');
      yourBox.innerHTML = `<div class="sa-label">Câu trả lời của bạn</div>`;
      const yourVal = document.createElement('div');
      yourVal.className = 'sa-box ' + (d.isCorrect ? 'correct' : 'wrong');
      yourVal.textContent = (d.yourAnswer && d.yourAnswer.trim()) ? d.yourAnswer : '(bỏ trống)';
      yourBox.appendChild(yourVal);
      qcard.appendChild(yourBox);
      if(!d.isCorrect){
        const correctBox = document.createElement('div');
        correctBox.innerHTML = `<div class="sa-label">Đáp án đúng</div>`;
        const correctVal = document.createElement('div');
        correctVal.className = 'sa-box correct';
        correctVal.textContent = d.correctAnswer;
        correctBox.appendChild(correctVal);
        qcard.appendChild(correctBox);
      }
    }

    main.appendChild(qcard);
  });

  wrap.appendChild(main);
  return wrap;
}

// Nén từng ảnh học sinh chọn (dùng chung compressImageFile với ảnh câu hỏi)
// rồi thêm vào mảng câu trả lời của câu tự luận, tối đa 6 ảnh.
// Overlay xem ảnh phóng to (chạm vào 1 ảnh đã tải lên để xem toàn màn
// hình). Vẽ trực tiếp bằng DOM, không qua render() để không ảnh hưởng màn
// hình bên dưới.
function openImageLightbox(images, startIndex){
  const existing = document.getElementById('imageLightboxOverlay');
  if(existing) existing.remove();
  let idx = startIndex || 0;

  const overlay = document.createElement('div');
  overlay.id = 'imageLightboxOverlay';
  overlay.className = 'image-lightbox-backdrop';
  overlay.onclick = (e)=>{ if(e.target===overlay) overlay.remove(); };

  const img = document.createElement('img');
  img.style.cssText = 'max-width:92vw; max-height:80vh; object-fit:contain; border-radius:10px; display:block;';
  img.src = images[idx];

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button'; closeBtn.textContent = '✕';
  closeBtn.style.cssText = 'position:fixed; top:calc(env(safe-area-inset-top,0px) + 14px); right:16px; width:36px; height:36px; border-radius:50%; border:none; background:rgba(255,255,255,0.12); color:#fff; font-size:16px; cursor:pointer;';
  closeBtn.onclick = ()=> overlay.remove();

  overlay.appendChild(img);
  overlay.appendChild(closeBtn);

  if(images.length > 1){
    const counter = document.createElement('div');
    counter.style.cssText = 'position:fixed; bottom:calc(env(safe-area-inset-bottom,0px) + 18px); left:0; right:0; text-align:center; color:#fff; font-size:13px; font-weight:600;';
    const updateCounter = ()=>{ counter.textContent = (idx+1) + ' / ' + images.length; img.src = images[idx]; };
    updateCounter();
    overlay.appendChild(counter);

    const mkNavBtn = (dir, symbol)=>{
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = symbol;
      b.style.cssText = `position:fixed; top:50%; ${dir<0?'left':'right'}:10px; transform:translateY(-50%); width:40px; height:40px; border-radius:50%; border:none; background:rgba(255,255,255,0.12); color:#fff; font-size:20px; cursor:pointer;`;
      b.onclick = (e)=>{ e.stopPropagation(); idx = (idx+dir+images.length)%images.length; updateCounter(); };
      return b;
    };
    overlay.appendChild(mkNavBtn(-1, '‹'));
    overlay.appendChild(mkNavBtn(1, '›'));
  }

  document.body.appendChild(overlay);
}

async function addEssayPhotos(questionId, files, onDone){
  essayPhotoProcessing = questionId;
  if(onDone) onDone();
  const arr = takeTestAnswers[questionId];
  for(const file of files){
    if(arr.length >= 6){ toast('Mỗi câu tự luận chỉ được nộp tối đa 6 ảnh'); break; }
    try{
      const { mime, base64 } = await compressImageFile(file);
      if(base64.length > 1_100_000){
        toast('Một ảnh vẫn còn quá lớn sau khi nén, hãy thử ảnh khác');
      } else {
        arr.push('data:' + mime + ';base64,' + base64);
      }
    }catch(e){
      toast('Lỗi xử lý ảnh: ' + (e.message||''));
    }
  }
  essayPhotoProcessing = null;
  if(onDone) onDone();
  updateTakeTestProgress();
}

function countAnsweredTestQuestions(){
  return takeTestOpen.questions.filter(q => {
    const a = takeTestAnswers[q.id];
    if(q.type==='true_false') return a && Object.keys(a).length === (q.items||[]).length;
    if(q.type==='essay') return Array.isArray(a) && a.length>0;
    return a!==undefined && a!=='';
  }).length;
}

// Called after any answer changes, post-mount, so it can safely look the
// bar up by id — the initial paint sets it directly (see renderTakeTest).
function updateTakeTestProgress(){
  if(!takeTestOpen) return;
  const fill = document.getElementById('takeTestProgressFill');
  const label = document.getElementById('takeTestProgressLabel');
  if(!fill || !label) return;
  const total = takeTestOpen.questions.length;
  const answered = countAnsweredTestQuestions();
  fill.style.width = (total ? (answered/total*100) : 0) + '%';
  label.textContent = `Đã trả lời ${answered}/${total} câu`;
}

/* 21-lam-bai-kiem-tra.js — Học sinh: giao diện đang làm bài kiểm tra (từng câu hỏi, thanh tiến độ, thêm ảnh bài tự luận, xác nhận nộp bài)
   (Phần 5500-5757 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

// Đồng hồ đếm ngược cho bài có giới hạn thời gian (giáo viên đặt trong lúc
// soạn bài) — bắt đầu chạy ngay khi học sinh bấm vào làm bài, hết giờ thì
// tự động nộp bài luôn (không cần xác nhận), khoá không cho làm tiếp.
function stopTakeTestCountdown(){
  if(takeTestCountdownHandle){ clearInterval(takeTestCountdownHandle); takeTestCountdownHandle = null; }
}
function startTakeTestCountdown(){
  stopTakeTestCountdown();
  if(!takeTestDeadline) return;
  takeTestCountdownHandle = setInterval(()=>{
    const remaining = Math.max(0, Math.ceil((takeTestDeadline - Date.now())/1000));
    const el = document.getElementById('takeTestCountdownDisplay');
    if(el){
      el.textContent = '⏱ ' + fmtTestCountdown(remaining);
      el.classList.toggle('low', remaining <= 60);
    }
    if(remaining <= 0){
      stopTakeTestCountdown();
      if(takeTestLocked || !takeTestOpen) return;
      takeTestLocked = true;
      toast('⏱ Hết giờ! Bài đã được tự động nộp');
      submitTest();
      render();
    }
  }, 1000);
}
function fmtTestCountdown(totalSeconds){
  const m = Math.floor(totalSeconds/60), s = totalSeconds%60;
  return String(m).padStart(2,'0') + ':' + String(s).padStart(2,'0');
}

function renderTakeTest(){
  const wrap = document.createElement('div');
  wrap.style.display = 'contents';
  const typeLabel = { mcq:'Trắc nghiệm', true_false:'Đúng / Sai', short_answer:'Trả lời ngắn', essay:'Tự luận' };

  const header = document.createElement('header');
  header.className = 'topbar';
  const titleEl = document.createElement('h1');
  titleEl.className = 'display';
  titleEl.style.cssText = 'font-size:18px; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;';
  titleEl.textContent = takeTestOpen.title;
  header.appendChild(titleEl);
  const topSubmitBtn = document.createElement('button');
  topSubmitBtn.className = 'top-submit-btn';
  topSubmitBtn.textContent = 'Nộp bài';
  topSubmitBtn.disabled = takeTestLocked;
  topSubmitBtn.onclick = showSubmitConfirm;
  header.appendChild(topSubmitBtn);
  wrap.appendChild(header);

  const main = document.createElement('main');

  const backLink = document.createElement('button');
  backLink.className = 'back-link';
  backLink.textContent = '← Thoát (không lưu)';
  backLink.style.marginBottom = '16px';
  backLink.disabled = takeTestLocked;
  backLink.onclick = ()=>{ stopTakeTestCountdown(); takeTestOpen = null; render(); };
  main.appendChild(backLink);

  if(takeTestOpen.timeLimitMinutes){
    const remaining = takeTestDeadline ? Math.max(0, Math.ceil((takeTestDeadline - Date.now())/1000)) : takeTestOpen.timeLimitMinutes*60;
    // Bọc trong 1 thanh "dính" (position:sticky) để đồng hồ luôn hiện ở đầu
    // màn hình dù học sinh cuộn xuống xem câu hỏi bên dưới — trước đây đồng
    // hồ chỉ nằm trong luồng cuộn bình thường nên cuộn xuống là mất hút.
    const cdBar = document.createElement('div');
    cdBar.className = 'take-test-timer-bar';
    const cd = document.createElement('div');
    cd.id = 'takeTestCountdownDisplay';
    cd.className = 'quiz-countdown' + (remaining<=60 ? ' low' : '');
    cd.textContent = '⏱ ' + fmtTestCountdown(remaining);
    cdBar.appendChild(cd);
    main.appendChild(cdBar);
  }

  const total = takeTestOpen.questions.length;
  const progressWrap = document.createElement('div');
  progressWrap.style.marginBottom = '20px';
  const progressBar = document.createElement('div');
  progressBar.className = 'test-progress-bar';
  const progressFill = document.createElement('div');
  progressFill.className = 'test-progress-fill';
  progressFill.id = 'takeTestProgressFill';
  progressBar.appendChild(progressFill);
  const progressLabel = document.createElement('div');
  progressLabel.className = 'tr-sub';
  progressLabel.id = 'takeTestProgressLabel';
  progressLabel.style.marginTop = '6px';
  progressWrap.appendChild(progressBar);
  progressWrap.appendChild(progressLabel);
  main.appendChild(progressWrap);
  const initAnswered = countAnsweredTestQuestions();
  progressFill.style.width = (total ? (initAnswered/total*100) : 0) + '%';
  progressLabel.textContent = `Đã trả lời ${initAnswered}/${total} câu`;

  if(takeTestOpen.attachmentName){
    const attachMime = takeTestOpen.attachmentMime || '';
    const isPdf = attachMime.includes('pdf');
    const isImage = attachMime.startsWith('image/');
    const attachCard = document.createElement('div');
    attachCard.style.cssText = 'display:flex; align-items:center; gap:10px; background:var(--bg-elev); border:1px solid var(--line); border-radius:12px; padding:12px; margin-bottom:18px;';
    const iconHtml = isImage
      ? `<img src="${takeTestOpen.attachmentData}" style="width:40px;height:40px;object-fit:cover;border-radius:8px;">`
      : `<div style="font-size:22px;">${isPdf ? '📕' : '📄'}</div>`;
    attachCard.innerHTML = `
      ${iconHtml}
      <div style="flex:1; min-width:0; font-size:13px; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(takeTestOpen.attachmentName)}</div>
    `;
    const viewBtn = document.createElement('button');
    viewBtn.type = 'button';
    viewBtn.textContent = '👁 Xem đề';
    viewBtn.style.cssText = 'font-size:12.5px; font-weight:700; border:none; color:var(--bg); background:var(--teal); padding:8px 12px; border-radius:9px; white-space:nowrap; cursor:pointer; flex-shrink:0;';
    viewBtn.onclick = ()=> openFilePreview({ name: takeTestOpen.attachmentName, mime: takeTestOpen.attachmentMime, dataUrl: takeTestOpen.attachmentData });
    attachCard.appendChild(viewBtn);
    main.appendChild(attachCard);
  }

  // Nhóm câu hỏi theo từng phần (Trắc nghiệm / Đúng-Sai / Trả lời ngắn / Tự luận) —
  // chỉ hiện 1 tiêu đề đầu mỗi phần (giống cách đề thi giấy vẫn ghi), thay vì dán
  // nhãn loại câu lên từng câu một. Phần nào không có câu nào thì không hiện.
  const TYPE_ORDER = ['mcq','true_false','short_answer','essay'];
  const ROMAN = ['I','II','III','IV'];
  const groups = TYPE_ORDER
    .map(type => ({ type, list: takeTestOpen.questions.filter(q=>q.type===type) }))
    .filter(g => g.list.length>0);

  groups.forEach((g, gi)=>{
    if(groups.length>1){
      const sectionHead = document.createElement('div');
      sectionHead.className = 'section-head';
      sectionHead.innerHTML = `<div class="section-title">${ROMAN[gi]}. ${typeLabel[g.type]||g.type}</div>`;
      main.appendChild(sectionHead);
    }

    g.list.forEach((q,i)=>{
    const qcard = document.createElement('div');
    qcard.className = 'qcard';

    const promptEl = document.createElement('div');
    promptEl.className = 'qcard-prompt';
    promptEl.innerHTML = `Câu ${i+1}: ${escapeHtml(q.prompt)}`;
    qcard.appendChild(promptEl);

    if(q.imageData){
      const img = document.createElement('img');
      img.src = q.imageData;
      img.style.maxWidth='100%'; img.style.maxHeight='220px'; img.style.borderRadius='10px'; img.style.display='block'; img.style.marginBottom='12px';
      qcard.appendChild(img);
    }

    if(q.type==='mcq'){
      q.options.forEach((opt,oi)=>{
        const row = document.createElement('div');
        row.className = 'opt-row' + (takeTestAnswers[q.id]===oi ? ' selected' : '');
        row.innerHTML = `<div class="opt-badge${takeTestAnswers[q.id]===oi?' selected':''}">${String.fromCharCode(65+oi)}</div><div class="opt-text">${escapeHtml(opt)}</div>`;
        row.onclick = ()=>{
          takeTestAnswers[q.id] = oi;
          // Update just this question's rows directly — no full re-render,
          // so the page never jumps back to the top while answering.
          Array.from(row.parentNode.children).forEach(sib=>{
            sib.classList.remove('selected');
            const b = sib.querySelector('.opt-badge'); if(b) b.classList.remove('selected');
          });
          row.classList.add('selected');
          row.querySelector('.opt-badge').classList.add('selected');
          updateTakeTestProgress();
        };
        qcard.appendChild(row);
      });
    } else if(q.type==='true_false'){
      if(!takeTestAnswers[q.id]) takeTestAnswers[q.id] = {};
      (q.items||[]).forEach((it,ii)=>{
        const itemBox = document.createElement('div');
        itemBox.className = 'tf-item';
        const itemLabel = document.createElement('div');
        itemLabel.className = 'tf-item-label';
        itemLabel.innerHTML = `${String.fromCharCode(97+ii)}) ${escapeHtml(it.text)}`;
        itemBox.appendChild(itemLabel);
        const optWrap = document.createElement('div');
        optWrap.className = 'tf-optwrap';
        [[true,'Đ','Đúng'],[false,'S','Sai']].forEach(([val,letter,label])=>{
          const row = document.createElement('div');
          row.className = 'opt-row' + (takeTestAnswers[q.id][ii]===val ? ' selected' : '');
          row.innerHTML = `<div class="opt-badge${takeTestAnswers[q.id][ii]===val?' selected':''}">${letter}</div><div class="opt-text">${label}</div>`;
          row.onclick = ()=>{
            takeTestAnswers[q.id][ii] = val;
            Array.from(optWrap.children).forEach(sib=>{
              sib.classList.remove('selected');
              const b = sib.querySelector('.opt-badge'); if(b) b.classList.remove('selected');
            });
            row.classList.add('selected');
            row.querySelector('.opt-badge').classList.add('selected');
            updateTakeTestProgress();
          };
          optWrap.appendChild(row);
        });
        itemBox.appendChild(optWrap);
        qcard.appendChild(itemBox);
      });
    } else if(q.type==='essay'){
      if(q.rubric){
        const rubricBox = document.createElement('div');
        rubricBox.className='tr-sub'; rubricBox.style.marginBottom='10px'; rubricBox.style.fontStyle='italic';
        rubricBox.textContent = 'Yêu cầu: ' + q.rubric;
        qcard.appendChild(rubricBox);
      }
      if(!Array.isArray(takeTestAnswers[q.id])) takeTestAnswers[q.id] = [];
      const photoHint = document.createElement('div');
      photoHint.className = 'tr-sub'; photoHint.style.marginBottom = '8px';
      photoHint.textContent = 'Chạm vào ảnh để xem to hơn. Dùng nút ‹ › để đổi thứ tự ảnh.';
      qcard.appendChild(photoHint);
      const photoGrid = document.createElement('div');
      photoGrid.className = 'essay-photo-grid';
      const renderPhotos = ()=>{
        photoGrid.innerHTML = '';
        const photos = takeTestAnswers[q.id];
        photos.forEach((src,pi)=>{
          const thumb = document.createElement('div');
          thumb.className = 'essay-photo-thumb';
          const img = document.createElement('img'); img.src = src;
          img.onclick = ()=> openImageLightbox(photos, pi);
          const rm = document.createElement('button');
          rm.type='button'; rm.textContent='✕'; rm.title='Xoá ảnh';
          rm.onclick = (e)=>{ e.stopPropagation(); photos.splice(pi,1); renderPhotos(); updateTakeTestProgress(); };
          thumb.appendChild(img); thumb.appendChild(rm);
          if(photos.length > 1){
            const reorderRow = document.createElement('div');
            reorderRow.className = 'essay-photo-reorder';
            const mkArrow = (dir, symbol, disabled)=>{
              const b = document.createElement('button');
              b.type='button'; b.textContent=symbol; b.disabled = disabled;
              b.onclick = (e)=>{
                e.stopPropagation();
                const tmp = photos[pi]; photos[pi] = photos[pi+dir]; photos[pi+dir] = tmp;
                renderPhotos();
              };
              return b;
            };
            reorderRow.appendChild(mkArrow(-1, '‹', pi===0));
            reorderRow.appendChild(mkArrow(1, '›', pi===photos.length-1));
            thumb.appendChild(reorderRow);
          }
          photoGrid.appendChild(thumb);
        });
        if(photos.length < 6){
          const addBtn = document.createElement('label');
          addBtn.className = 'essay-photo-add';
          addBtn.textContent = essayPhotoProcessing===q.id ? '…' : '+';
          const input = document.createElement('input');
          input.type='file'; input.accept='image/*'; input.multiple=true; input.style.display='none';
          input.onchange = ()=>{ if(input.files.length) addEssayPhotos(q.id, Array.from(input.files), renderPhotos); };
          addBtn.appendChild(input);
          photoGrid.appendChild(addBtn);
        }
      };
      renderPhotos();
      qcard.appendChild(photoGrid);
    } else {
      const input = document.createElement('input');
      input.type = 'text';
      input.placeholder = 'Nhập câu trả lời';
      input.value = takeTestAnswers[q.id] || '';
      input.style.width = '100%'; input.style.boxSizing = 'border-box';
      input.style.background='var(--bg-elev)'; input.style.border='1.5px solid var(--line)';
      input.style.color='var(--white)'; input.style.borderRadius='12px'; input.style.padding='12px 14px'; input.style.fontSize='14px';
      input.oninput = ()=>{ takeTestAnswers[q.id] = input.value; updateTakeTestProgress(); };
      qcard.appendChild(input);
    }

    main.appendChild(qcard);
    });
  });

  wrap.appendChild(main);
  return wrap;
}

// Shows the "Nộp bài?" confirmation as a direct DOM overlay (bypassing the
// global render() cycle) so the question list underneath never gets torn
// down and re-scrolled while the dialog is open.
function showSubmitConfirm(){
  if(document.getElementById('submitConfirmOverlay')) return;
  const total = takeTestOpen.questions.length;
  const answeredCount = countAnsweredTestQuestions();
  const unanswered = total - answeredCount;

  const overlay = document.createElement('div');
  overlay.id = 'submitConfirmOverlay';
  overlay.className = 'modal-backdrop';
  overlay.onclick = (e)=>{ if(e.target===overlay) overlay.remove(); };

  const card = document.createElement('div');
  card.className = 'modal-card';
  card.innerHTML = `
    <div class="modal-title display">Nộp bài?</div>
    <p style="color:var(--ink-soft); font-size:14px; line-height:1.6; margin:0 0 4px;">
      Bạn đã làm ${answeredCount}/${total} câu.
      ${unanswered>0 ? `Còn <b style="color:var(--coral);">${unanswered} câu chưa làm</b>. Vẫn muốn nộp bài?` : 'Bạn đã làm hết tất cả câu hỏi.'}
    </p>
  `;

  const btnRow = document.createElement('div');
  btnRow.style.display='flex'; btnRow.style.gap='10px'; btnRow.style.marginTop='22px';
  const cancelBtn = document.createElement('button');
  cancelBtn.className='save-btn'; cancelBtn.style.background='var(--bg-elev)'; cancelBtn.style.color='var(--white)'; cancelBtn.style.border='1px solid var(--line)';
  cancelBtn.textContent='Làm tiếp';
  cancelBtn.onclick = ()=> overlay.remove();
  const confirmBtn = document.createElement('button');
  confirmBtn.className='save-btn';
  confirmBtn.textContent='Nộp bài';
  confirmBtn.onclick = async ()=>{
    confirmBtn.disabled = true; cancelBtn.disabled = true;
    confirmBtn.textContent = 'Đang nộp…';
    const ok = await submitTest();
    if(ok){ overlay.remove(); }
    else { confirmBtn.disabled = false; cancelBtn.disabled = false; confirmBtn.textContent = 'Nộp bài'; }
  };
  btnRow.appendChild(cancelBtn); btnRow.appendChild(confirmBtn);
  card.appendChild(btnRow);
  overlay.appendChild(card);
  $app.appendChild(overlay);
}

/* 22-nhac-nho-day-hoc.js — Đăng ký/huỷ nhận thông báo nhắc ôn tập đúng giờ mỗi ngày (Web Push)
   (Phần 5758-5883 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

/* ---- daily push reminder (works even when app is fully closed) ---- */
function urlBase64ToUint8Array(base64String){
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const arr = new Uint8Array(raw.length);
  for(let i=0; i<raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}
function pushServerReady(){ return !PUSH_SERVER_URL.includes('YOUR-SUBDOMAIN'); }

async function subscribePush(hour, minute){
  if(!pushServerReady()){
    toast('Chưa thiết lập máy chủ nhắc nhở — xem HUONG-DAN.md');
    return false;
  }
  if(!('serviceWorker' in navigator) || !('PushManager' in window)){
    // Trên iPhone/iPad, lý do hầu như luôn là: chưa "Thêm vào màn hình
    // chính" — Safari mở qua tab thường không có Push API, kể cả bản iOS
    // mới nhất. Nói rõ ra thay vì chỉ báo chung chung "không hỗ trợ".
    if(isIOSDevice() && !isStandaloneMode()){
      toast('Hãy Thêm vào Màn hình chính trước (Chia sẻ ⬆️ → Thêm vào MH chính) để bật nhắc đúng giờ');
    } else {
      toast('Trình duyệt này không hỗ trợ nhắc đúng giờ');
    }
    return false;
  }
  const granted = await requestReminderPermission();
  if(!granted){ toast('Bạn cần cho phép thông báo trong trình duyệt'); return false; }
  try{
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if(!sub){
      const res = await fetch(PUSH_SERVER_URL + '/vapid-public-key');
      if(!res.ok) throw new Error('Máy chủ lỗi khi lấy khoá VAPID (HTTP ' + res.status + ')');
      const data = await res.json();
      if(!data.publicKey) throw new Error('Máy chủ chưa có VAPID_PUBLIC_KEY — kiểm tra lại Secrets trong Cloudflare Worker');
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(data.publicKey)
      });
    }
    const subRes = await fetch(PUSH_SERVER_URL + '/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: sub.toJSON(),
        hour, minute,
        tzOffsetMinutes: -new Date().getTimezoneOffset(),
        label: 'on-tap',
        userId: AUTH.userId || null
      })
    });
    if(!subRes.ok){
      const body = await subRes.text().catch(()=>'');
      throw new Error('Máy chủ từ chối đăng ký (HTTP ' + subRes.status + ') ' + body);
    }
    return true;
  }catch(e){
    console.error(e);
    toast('Lỗi: ' + (e && e.message ? e.message : String(e)));
    return false;
  }
}

async function unsubscribePush(){
  try{
    if(!('serviceWorker' in navigator)) return;
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if(sub){
      if(pushServerReady()){
        await fetch(PUSH_SERVER_URL + '/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: sub.endpoint })
        }).catch(()=>{});
      }
      await sub.unsubscribe();
    }
  }catch(e){ /* ignore */ }
}

async function togglePushReminder(on){
  if(on){
    const hh = DATA.settings.pushHour ?? 20;
    const mm = DATA.settings.pushMinute ?? 0;
    const ok = await subscribePush(hh, mm);
    if(!ok){ render(); return; }
    DATA.settings.pushEnabled = true;
  } else {
    await unsubscribePush();
    DATA.settings.pushEnabled = false;
  }
  await saveData();
  render();
}

async function updatePushTime(hh, mm){
  DATA.settings.pushHour = hh;
  DATA.settings.pushMinute = mm;
  await saveData();
  if(DATA.settings.pushEnabled){
    const ok = await subscribePush(hh, mm);
    if(ok) toast('Đã cập nhật giờ nhắc ✓');
  }
}

function showRestartOverlay(){
  $app.innerHTML = `
    <div style="position:absolute;inset:0;z-index:999;display:flex;flex-direction:column;
      align-items:center;justify-content:center;gap:16px;background:var(--bg);">
      <div style="width:56px;height:56px;border-radius:16px;
        background:linear-gradient(155deg,#251f42,#191730 60%);border:1px solid var(--line);
        display:flex;align-items:center;justify-content:center;font-size:26px;">📇</div>
      <div class="display" style="font-size:16px;font-weight:600;color:var(--white);">Đang khởi động lại...</div>
      <div style="font-size:12px;color:var(--ink-faint);">Có bản cập nhật mới</div>
    </div>
  `;
}

async function hardRestart(){
  showRestartOverlay();
  // Close the IndexedDB connection ourselves instead of letting the page
  // teardown do it — an old page silently holding the connection open is
  // what causes the "blocked"/stuck-version bugs after an update.
  try{
    if(_dbPromise){ const db = await _dbPromise; db.close(); }
  }catch(e){ /* ignore */ }
  // A real navigation (not a soft reload) fully tears down and re-fetches
  // the app — the closest a PWA can get to actually exiting and relaunching.
  location.replace(location.pathname + location.search);
}

/* 23-cap-nhat-va-giao-dien.js — Phát hiện bản cập nhật mới từ service worker và áp dụng, cùng với việc áp dụng giao diện sáng/tối (theme)
   (Phần 5884-5962 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

/* ---- service worker update detection ---- */
let waitingWorker = null;
let updateApplyPending = false;

function applyUpdate(worker){
  waitingWorker = worker;
  if(updateApplyPending) return;

  // Guard against a reload loop in case the browser keeps reporting a
  // "waiting" worker right after we already reloaded for one.
  const last = Number(sessionStorage.getItem('srs_last_update_reload') || 0);
  if(Date.now() - last < 8000) return;

  // If the person is actively typing (e.g. writing a new card), wait until
  // they're done instead of yanking the page out from under them.
  const active = document.activeElement;
  const isTyping = active && (active.tagName==='TEXTAREA' || active.tagName==='INPUT') && document.body.contains(active);
  // Riêng màn "Thêm thẻ" còn dở (còn chữ chưa lưu): đừng chỉ dựa vào việc
  // đang gõ trong Ô NÀO — người dùng bấm sang ô khác (Mặt trước -> Mặt sau)
  // vẫn tính là blur nhưng họ CHƯA soạn xong thẻ. Đợi tới khi lưu xong/huỷ
  // (addCardDraft rỗng) hoặc rời màn này hẳn rồi mới khởi động lại.
  const isComposingCard = (VIEW === 'add' && addCardDraftHasContent()) || VIEW === 'vocab-add' || VIEW === 'vocab-bulk';
  if(isTyping || isComposingCard){
    const retry = ()=> applyUpdate(worker);
    if(isTyping) active.addEventListener('blur', retry, {once:true});
    if(isComposingCard) setTimeout(retry, 5000);
    return;
  }

  updateApplyPending = true;
  toast('Đang cập nhật app...');
  sessionStorage.setItem('srs_last_update_reload', String(Date.now()));
  setTimeout(()=>{
    showRestartOverlay();
    worker.postMessage('SKIP_WAITING');
  }, 600);
}

function initServiceWorkerUpdates(){
  if(!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('service-worker.js').then(reg=>{
    if(reg.waiting) applyUpdate(reg.waiting);
    reg.addEventListener('updatefound', ()=>{
      const nw = reg.installing;
      nw.addEventListener('statechange', ()=>{
        if(nw.state === 'installed' && navigator.serviceWorker.controller){
          applyUpdate(nw);
        }
      });
    });
    // check for a new version every time the app becomes visible
    document.addEventListener('visibilitychange', ()=>{
      if(document.visibilityState === 'visible') reg.update();
    });
  }).catch(()=>{ /* ignore, e.g. running from file:// */ });
  navigator.serviceWorker.addEventListener('controllerchange', ()=>{
    // Đang soạn từ vựng → chờ tới khi rời màn đó rồi mới khởi động lại.
    const busy = ()=> VIEW === 'vocab-add' || VIEW === 'vocab-bulk';
    if(!busy()){ hardRestart(); return; }
    const t = setInterval(()=>{ if(!busy()){ clearInterval(t); hardRestart(); } }, 3000);
  });
}

function applyTheme(){
  const pref = (DATA.settings && DATA.settings.theme) || 'system';
  try{ localStorage.setItem('srs_theme', pref); }catch(e){ /* ignore */ }

  const effective = (pref === 'system')
    ? ((window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark')
    : pref;

  if(effective === 'light') document.documentElement.setAttribute('data-theme', 'light');
  else document.documentElement.removeAttribute('data-theme');

  const metaColor = document.querySelector('meta[name="theme-color"]');
  if(metaColor) metaColor.setAttribute('content', effective==='light' ? '#eae6d9' : '#14151f');
  const metaStatusBar = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if(metaStatusBar) metaStatusBar.setAttribute('content', effective==='light' ? 'default' : 'black-translucent');
}

let _systemThemeWatching = false;
function watchSystemTheme(){
  if(_systemThemeWatching || !window.matchMedia) return;
  _systemThemeWatching = true;
  const mq = window.matchMedia('(prefers-color-scheme: light)');
  const handler = ()=>{ if(((DATA.settings && DATA.settings.theme) || 'system') === 'system') applyTheme(); };
  if(mq.addEventListener) mq.addEventListener('change', handler);
  else if(mq.addListener) mq.addListener(handler); // older Safari
}

/* 24-tro-choi-ghep-the.js — Trò chơi "Ghép thẻ": hiện 2 cột câu hỏi/đáp án
   đã xáo trộn riêng, chạm 1 ô mỗi cột để ghép đúng cặp. Không ảnh hưởng
   lịch ôn tập — chỉ để luyện lại nhanh, vui hơn là lật thẻ tuần tự. */

function stopMatchGameTimer(){
  if(matchGameTimerHandle){ clearInterval(matchGameTimerHandle); matchGameTimerHandle = null; }
}
function shuffleArr(arr){
  const a = arr.slice();
  for(let i=a.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; }
  return a;
}
function fmtElapsed(ms){
  const s = Math.max(0, Math.round(ms/1000));
  const m = Math.floor(s/60), r = s%60;
  return m>0 ? `${m}:${String(r).padStart(2,'0')}` : `${r}s`;
}

// Chuẩn bị dữ liệu 1 ván ghép thẻ mới cho 1 bộ thẻ (và các bộ thẻ phụ bên trong).
function startMatchGame(subjectId){
  const cards = subjectCards(subjectId).filter(c=>{
    const back = correctAnswerText(c);
    return back && back.trim();
  });
  if(cards.length < 3){
    toast('Cần ít nhất 3 thẻ trong bộ này để chơi ghép thẻ');
    return;
  }
  const picked = shuffleArr(cards).slice(0, Math.min(8, cards.length));

  matchGameSubjectId = subjectId;
  matchGamePairs = picked.map(c=>({
    cardId: c.id,
    front: (c.type==='cloze') ? clozeQuestionPlainText(c.front, c.clozeIndex) : c.front,
    back: correctAnswerText(c),
  }));
  matchGameLeftOrder = shuffleArr(matchGamePairs.map(p=>p.cardId));
  matchGameRightOrder = shuffleArr(matchGamePairs.map(p=>p.cardId));
  matchGameMatchedIds = new Set();
  matchGameSelectedLeft = null;
  matchGameSelectedRight = null;
  matchGameWrongFlash = null;
  matchGameMistakes = 0;
  matchGameStartedAt = Date.now();
  matchGameFinishedAt = null;

  stopMatchGameTimer();
  matchGameTimerHandle = setInterval(()=>{
    const el = document.getElementById('matchGameTimer');
    if(el && !matchGameFinishedAt) el.textContent = fmtElapsed(Date.now()-matchGameStartedAt);
  }, 1000);

  setView('match');
}

function closeMatchGame(){
  stopMatchGameTimer();
  setView('home');
}

function matchGamePick(side, cardId){
  // Đã ghép xong rồi, hoặc đang chớp đỏ chờ tự bỏ chọn — chưa bấm được lúc này.
  if(matchGameMatchedIds.has(cardId) || matchGameWrongFlash) return;

  if(side==='left') matchGameSelectedLeft = (matchGameSelectedLeft===cardId) ? null : cardId;
  else matchGameSelectedRight = (matchGameSelectedRight===cardId) ? null : cardId;

  if(matchGameSelectedLeft && matchGameSelectedRight){
    if(matchGameSelectedLeft === matchGameSelectedRight){
      matchGameMatchedIds.add(matchGameSelectedLeft);
      matchGameSelectedLeft = null;
      matchGameSelectedRight = null;
      if(matchGameMatchedIds.size === matchGamePairs.length){
        matchGameFinishedAt = Date.now();
        stopMatchGameTimer();
      }
    } else {
      matchGameMistakes += 1;
      matchGameWrongFlash = {left: matchGameSelectedLeft, right: matchGameSelectedRight};
      setTimeout(()=>{
        matchGameWrongFlash = null;
        matchGameSelectedLeft = null;
        matchGameSelectedRight = null;
        render();
      }, 550);
    }
  }
  render();
}

function renderMatchGame(){
  const wrap = document.createElement('div');
  wrap.style.display = 'contents';

  const subject = subjectById(matchGameSubjectId);

  const header = document.createElement('header');
  header.className = 'topbar';
  header.innerHTML = `<button class="back-link" style="margin:0;">← Đóng</button><h1 class="display" style="font-size:17px;">🧩 ${subject?escapeHtml(subject.name):'Ghép thẻ'}</h1>`;
  header.querySelector('.back-link').onclick = ()=> closeMatchGame();
  wrap.appendChild(header);

  const main = document.createElement('main');

  const statsRow = document.createElement('div');
  statsRow.className = 'match-stats-row';
  statsRow.innerHTML = `
    <span>⏱ <span id="matchGameTimer">${fmtElapsed((matchGameFinishedAt||Date.now())-matchGameStartedAt)}</span></span>
    <span>${matchGameMatchedIds.size}/${matchGamePairs.length} cặp · ${matchGameMistakes} lần sai</span>
  `;
  main.appendChild(statsRow);

  if(matchGameFinishedAt){
    const done = document.createElement('div');
    done.className = 'review-done';
    done.style.cssText = 'height:auto; padding:40px 20px;';
    done.innerHTML = `
      <div class="glyph">🎉</div>
      <h2 class="display">Ghép xong hết!</h2>
      <p>Mất ${fmtElapsed(matchGameFinishedAt-matchGameStartedAt)}, sai ${matchGameMistakes} lần.</p>
    `;
    const btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex; gap:10px; width:100%; max-width:320px;';
    const again = document.createElement('button');
    again.className = 'hero-btn'; again.textContent = 'Chơi lại';
    again.onclick = ()=> startMatchGame(matchGameSubjectId);
    const home = document.createElement('button');
    home.className = 'save-btn';
    home.style.background = 'var(--bg-elev)'; home.style.color = 'var(--white)'; home.style.border = '1px solid var(--line)';
    home.textContent = 'Về trang chủ';
    home.onclick = ()=> closeMatchGame();
    btnRow.appendChild(again); btnRow.appendChild(home);
    done.appendChild(btnRow);
    main.appendChild(done);
    wrap.appendChild(main);
    return wrap;
  }

  const grid = document.createElement('div');
  grid.className = 'match-grid';

  function buildCol(order, side, selectedId){
    const col = document.createElement('div');
    col.className = 'match-col';
    order.forEach(cardId=>{
      const pair = matchGamePairs.find(p=>p.cardId===cardId);
      const text = side==='left' ? pair.front : pair.back;
      const btn = document.createElement('button');
      btn.type = 'button';
      const matched = matchGameMatchedIds.has(cardId);
      const wrongHere = matchGameWrongFlash && matchGameWrongFlash[side]===cardId;
      btn.className = 'match-tile' + (matched?' matched':'') + (selectedId===cardId?' selected':'') + (wrongHere?' wrong':'');
      btn.innerHTML = escapeHtml(text);
      btn.disabled = matched;
      btn.onclick = ()=> matchGamePick(side, cardId);
      col.appendChild(btn);
    });
    return col;
  }

  grid.appendChild(buildCol(matchGameLeftOrder, 'left', matchGameSelectedLeft));
  grid.appendChild(buildCol(matchGameRightOrder, 'right', matchGameSelectedRight));
  main.appendChild(grid);

  wrap.appendChild(main);
  return wrap;
}
/* 25-khoi-dong.js — Điểm khởi động app: tải dữ liệu, áp dụng giao diện, vẽ màn hình đầu tiên, bật kiểm tra cập nhật & đồng bộ nền
   (Phần 5963-5980 của app.js gốc, tách ra để dễ tìm & dễ sửa.) */

/* ---------------- INIT ---------------- */
(async function init(){
  $app.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;color:#7b7a8c;font-family:Inter,sans-serif;font-size:14px;">Đang tải...</div>';
  loadAuth();
  await loadData();
  applyTheme();
  watchSystemTheme();
  // Nếu có bản nháp thẻ đang soạn dở còn sót lại (kể cả sau khi app phải
  // khởi động lại hẳn để cập nhật), mở thẳng vào màn Thêm thẻ với đúng chữ
  // đó thay vì để mất — xem giải thích ở khai báo addCardDraft phía trên.
  const _restoringDraft = addCardDraftHasContent();
  if(_restoringDraft){
    VIEW = 'add';
    if(addCardDraft.type) addCardType = addCardDraft.type;
    if(addCardDraft.subjectId) addSubjectChoice = addCardDraft.subjectId;
  }
  let _restoringVocab = false;
  if(!_restoringDraft) _restoringVocab = restoreVocabAddDraft();
  render();
  if(_restoringDraft) toast('Đã khôi phục thẻ bạn đang soạn dở');
  else if(_restoringVocab) toast('Đã khôi phục từ vựng bạn đang soạn dở');
  initServiceWorkerUpdates();
  preloadIpaBigDict();
  silentInitialSync();
  if(AUTH.token){
    loadNotifications();
    setInterval(()=>{ if(AUTH.token) loadNotifications(); }, 60000);
  }
  document.addEventListener('visibilitychange', ()=>{
    if(document.visibilityState === 'visible' && AUTH.token) loadNotifications();
  });
})();/* 26-nhap-de-tu-file.js — Giáo viên tải lên 1 file Word (.docx) đề kiểm tra soạn theo mẫu
   "PHẦN I. TRẮC NGHIỆM / PHẦN II. ĐÚNG-SAI / PHẦN III. TRẢ LỜI NGẮN" kèm đáp án (ĐA:...),
   app tự đọc file (kể cả công thức toán chèn bằng Word Equation), tự nhận diện từng câu
   + đáp án, rồi thêm thẳng vào bài kiểm tra đang soạn — không cần gõ tay lại từng câu. */

/* ---------------- ĐỌC FILE .DOCX THÀNH VĂN BẢN (giữ nguyên công thức toán, hiện ra
   đúng như trong Word — không đổi thành ký tự thường) ----------------
   .docx thực chất là 1 file zip chứa word/document.xml. Mỗi công thức toán chèn bằng
   Word Equation được lưu dưới dạng cây <m:oMath>...</m:oMath> (phân số, luỹ thừa, căn...)
   chứ không phải chữ thường. Hàm omlToText() dưới đây "đọc hiểu" cây đó và viết lại
   thành cú pháp LaTeX chuẩn (ví dụ phân số 5π/12 → "\frac{5π}{12}"), bọc trong cặp dấu
   "$...$" — đúng định dạng mà app này đã hỗ trợ sẵn để hiển thị công thức toán bằng
   KaTeX (xem renderMathIn() trong phần "Công thức toán học"). Nhờ vậy câu hỏi/phương án
   nhập vào hiện ra phân số, căn, số mũ... y hệt bản Word gốc, không phải "(5π)/(12)". */

/* ---------------- CÔNG THỨC KIỂU CŨ: MathType / Equation Editor 3.0 (OLE + ảnh WMF) ----------------
   Nhiều đề (nhất là đề soạn lâu năm, gõ bằng MathType) không chèn công thức theo kiểu
   Word Equation (<m:oMath>) mà chèn dưới dạng object OLE (ProgID "Equation.DSMT4"...),
   Word chỉ lưu kèm 1 ảnh xem trước định dạng .wmf (Windows Metafile) — trình duyệt
   KHÔNG hiển thị được .wmf trực tiếp. Bộ hàm dưới đây tự đọc từng file .wmf này (nó chỉ
   là 1 chuỗi lệnh vẽ GDI rất đơn giản: chọn font, viết chữ, vẽ vài đường thẳng cho dấu
   gạch phân số/căn...) và "vẽ lại" bằng <canvas>, xuất ra ảnh PNG (base64) chèn thẳng vào
   câu hỏi/phương án bằng cú pháp {{IMG:data:image/png;base64,...}} — xem renderInlineImages().
   Không phải trình đọc WMF tổng quát, chỉ đủ cho đúng những lệnh MathType hay dùng. */
const WMF_REC = {
  EOF:0x0000, SAVEDC:0x001E, SETBKMODE:0x0102, SETMAPMODE:0x0103,
  RESTOREDC:0x0127, SELECTOBJECT:0x012D, SETTEXTALIGN:0x012E,
  SETBKCOLOR:0x0201, SETTEXTCOLOR:0x0209, SETWINDOWORG:0x020B, SETWINDOWEXT:0x020C,
  SETVIEWPORTORG:0x020D, SETVIEWPORTEXT:0x020E, OFFSETWINDOWORG:0x020F,
  LINETO:0x0213, MOVETO:0x0214, POLYGON:0x0324, POLYLINE:0x0325,
  SCALEWINDOWEXT:0x0410, SCALEVIEWPORTEXT:0x0412, ELLIPSE:0x0418, RECTANGLE:0x041B,
  TEXTOUT:0x0521, POLYPOLYGON:0x0538, ESCAPE:0x0626, ARC:0x0817,
  EXTTEXTOUT:0x0A32, DELETEOBJECT:0x01F0, CREATEPENINDIRECT:0x02FA,
  CREATEFONTINDIRECT:0x02FB, CREATEBRUSHINDIRECT:0x02FC,
};
function wmfRgbFromColorRef(v){
  const r=v&0xff, g=(v>>8)&0xff, b=(v>>16)&0xff;
  return `rgb(${r},${g},${b})`;
}
function wmfReadFontFace(bytes, offset){
  let s='';
  for(let i=offset;i<bytes.length;i++){ if(bytes[i]===0) break; s+=String.fromCharCode(bytes[i]); }
  return s;
}
// MathType chỉ dùng vài font quen thuộc; font "Symbol"/"MT Extra" độc quyền không có sẵn
// trên máy người dùng nên xấp xỉ bằng font hệ thống — vài ký hiệu đặc biệt có thể lệch
// chút ít, chấp nhận được vì mục đích là xem lại/duyệt câu hỏi, không phải bản in.
function wmfMapFontFamily(face){
  const f=(face||'').toLowerCase();
  if(f.includes('symbol')) return 'Symbol, "Times New Roman", serif';
  if(f.includes('mt extra') || f.includes('euclid')) return '"Times New Roman", serif';
  if(f.includes('times')) return '"Times New Roman", Times, serif';
  if(f.includes('arial') || f.includes('helvetica')) return 'Arial, Helvetica, sans-serif';
  if(f.includes('courier')) return '"Courier New", monospace';
  return '"Times New Roman", Times, serif';
}
function wmfReadPlaceableHeader(buf){
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if(dv.getUint32(0,true) !== 0x9AC6CDD7) return null;
  const left=dv.getInt16(6,true), top=dv.getInt16(8,true);
  const right=dv.getInt16(10,true), bottom=dv.getInt16(12,true);
  const inch = dv.getUint16(14,true) || 1440;
  return {left,top,right,bottom,inch};
}
function wmfParseRecords(buf){
  let off=0;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if(dv.getUint32(0,true) === 0x9AC6CDD7) off = 22;
  off += 18; // standard WMF header
  const records=[];
  while(off+6 <= buf.length){
    const sizeWords = dv.getUint32(off,true);
    if(sizeWords < 3) break;
    const func = dv.getUint16(off+4,true);
    const paramEnd = off + sizeWords*2;
    if(paramEnd > buf.length) break;
    records.push({func, params: buf.subarray(off+6, paramEnd)});
    off = paramEnd;
    if(func === WMF_REC.EOF) break;
  }
  return records;
}
// dpi ở đây chỉ để chọn độ nét khi vẽ ra canvas (nét hơn khi phóng to), KHÔNG phải độ
// phân giải gốc của file — kích thước thật (bao nhiêu inch) lấy từ Aldus Placeable Header
// (bbox + trường "inch"): CHÍNH XÁC là cách Word/libwmf tính, đã đối chiếu khớp.
function wmfGetRenderSize(buf, dpi){
  dpi = dpi || 220;
  const ph = wmfReadPlaceableHeader(buf);
  if(ph){
    const wIn = Math.abs(ph.right-ph.left)/ph.inch, hIn = Math.abs(ph.bottom-ph.top)/ph.inch;
    return { width: Math.max(1, Math.round(wIn*dpi)), height: Math.max(1, Math.round(hIn*dpi)), dpiScale: dpi/ph.inch };
  }
  const records = wmfParseRecords(buf);
  let w=100, h=40;
  for(const {func, params} of records){
    if(func === WMF_REC.SETWINDOWEXT){
      const dv = new DataView(params.buffer, params.byteOffset, params.byteLength);
      h = Math.abs(dv.getInt16(0,true)) || h;
      w = Math.abs(dv.getInt16(2,true)) || w;
      break;
    }
  }
  return { width:w, height:h, dpiScale:1 };
}
function wmfRenderToCanvas(buf, canvas, scale){
  const records = wmfParseRecords(buf);
  const ctx = canvas.getContext('2d');
  // Bảng đối tượng GDI (font/bút vẽ...) — WMF thực sự TÁI SỬ DỤNG lại đúng chỉ số vừa bị
  // xoá (DeleteObject) cho lệnh Create* kế tiếp (giống cách Windows cấp phát handle thật).
  // Nếu chỉ push() thêm vào cuối mảng thì mọi SelectObject sau lần Delete đầu tiên sẽ
  // trỏ lệch chỉ số — chọn NHẦM font, chữ bị vẽ sai kiểu/méo.
  const objects = [];
  function createObject(obj){
    for(let i=0;i<objects.length;i++){ if(objects[i]===null){ objects[i]=obj; return; } }
    objects.push(obj);
  }
  let curPen = {color:'rgb(0,0,0)', width:1};
  let curBrush = {color:null};
  let curFont = {family:'"Times New Roman", Times, serif', size:12, italic:false, bold:false};
  let textColor = 'rgb(0,0,0)';
  let textAlign = 0;
  let curX=0, curY=0;
  let winOrgX=0, winOrgY=0, winExtX=1, winExtY=1;
  let vpOrgX=0, vpOrgY=0, vpExtX=0, vpExtY=0;
  const saveStack=[];
  function mapX(x){ if(vpExtX) return ((x-winOrgX)*(vpExtX/winExtX)+vpOrgX)*scale; return (x-winOrgX)*scale; }
  function mapY(y){ if(vpExtY) return ((y-winOrgY)*(vpExtY/winExtY)+vpOrgY)*scale; return (y-winOrgY)*scale; }
  function mapLen(len, horiz){
    if(horiz && vpExtX) return Math.abs(len*(vpExtX/winExtX))*scale;
    if(!horiz && vpExtY) return Math.abs(len*(vpExtY/winExtY))*scale;
    return Math.abs(len)*scale;
  }
  function drawText(str,x,y){
    if(!str) return;
    const px=mapX(x), py=mapY(y);
    const fontPx = Math.max(6, mapLen(curFont.size, false));
    ctx.font = `${curFont.italic?'italic ':''}${curFont.bold?'bold ':''}${fontPx}px ${curFont.family}`;
    ctx.fillStyle = textColor;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillText(str, px, py);
  }
  for(const {func, params} of records){
    const dv = new DataView(params.buffer, params.byteOffset, params.byteLength);
    const i16=(o)=>dv.getInt16(o,true), u16=(o)=>dv.getUint16(o,true), u32=(o)=>dv.getUint32(o,true);
    switch(func){
      case WMF_REC.SAVEDC:
        saveStack.push({curPen,curBrush,curFont,textColor,textAlign,curX,curY}); break;
      case WMF_REC.RESTOREDC: {
        const s = saveStack.pop();
        if(s){ curPen=s.curPen; curBrush=s.curBrush; curFont=s.curFont; textColor=s.textColor; textAlign=s.textAlign; curX=s.curX; curY=s.curY; }
        break;
      }
      case WMF_REC.SETTEXTCOLOR: textColor = wmfRgbFromColorRef(u32(0)); break;
      case WMF_REC.SETTEXTALIGN: textAlign = u16(0); break;
      case WMF_REC.SETWINDOWORG: winOrgY=i16(0); winOrgX=i16(2); break;
      case WMF_REC.SETWINDOWEXT: winExtY=i16(0)||1; winExtX=i16(2)||1; break;
      case WMF_REC.SETVIEWPORTORG: vpOrgY=i16(0); vpOrgX=i16(2); break;
      case WMF_REC.SETVIEWPORTEXT: vpExtY=i16(0)||1; vpExtX=i16(2)||1; break;
      case WMF_REC.OFFSETWINDOWORG: winOrgX += i16(2); winOrgY += i16(0); break;
      case WMF_REC.MOVETO: curY=i16(0); curX=i16(2); break;
      case WMF_REC.LINETO: {
        const y=i16(0), x=i16(2);
        ctx.strokeStyle = curPen.color; ctx.lineWidth = Math.max(1, mapLen(curPen.width,true));
        ctx.beginPath(); ctx.moveTo(mapX(curX),mapY(curY)); ctx.lineTo(mapX(x),mapY(y)); ctx.stroke();
        curX=x; curY=y; break;
      }
      case WMF_REC.POLYLINE: case WMF_REC.POLYGON: {
        const n=u16(0);
        ctx.beginPath();
        for(let k=0;k<n;k++){
          const px=i16(2+k*4), py=i16(2+k*4+2);
          if(k===0) ctx.moveTo(mapX(px),mapY(py)); else ctx.lineTo(mapX(px),mapY(py));
        }
        if(func===WMF_REC.POLYGON){ ctx.closePath(); if(curBrush.color){ ctx.fillStyle=curBrush.color; ctx.fill(); } }
        ctx.strokeStyle=curPen.color; ctx.lineWidth=Math.max(1, mapLen(curPen.width,true)); ctx.stroke();
        break;
      }
      case WMF_REC.POLYPOLYGON: {
        const nPoly=u16(0); const counts=[];
        for(let p=0;p<nPoly;p++) counts.push(u16(2+p*2));
        let po = 2+nPoly*2;
        ctx.beginPath();
        for(const cnt of counts){
          for(let k=0;k<cnt;k++){
            const px=i16(po+k*4), py=i16(po+k*4+2);
            if(k===0) ctx.moveTo(mapX(px),mapY(py)); else ctx.lineTo(mapX(px),mapY(py));
          }
          ctx.closePath(); po += cnt*4;
        }
        if(curBrush.color){ ctx.fillStyle=curBrush.color; ctx.fill(); }
        ctx.strokeStyle=curPen.color; ctx.lineWidth=Math.max(1, mapLen(curPen.width,true)); ctx.stroke();
        break;
      }
      case WMF_REC.RECTANGLE: {
        const bot=i16(0), right=i16(2), top=i16(4), left=i16(6);
        const x=mapX(left), y=mapY(top), w=mapX(right)-mapX(left), h=mapY(bot)-mapY(top);
        if(curBrush.color){ ctx.fillStyle=curBrush.color; ctx.fillRect(x,y,w,h); }
        ctx.strokeStyle=curPen.color; ctx.lineWidth=Math.max(1, mapLen(curPen.width,true)); ctx.strokeRect(x,y,w,h);
        break;
      }
      case WMF_REC.ELLIPSE: {
        const bot=i16(0), right=i16(2), top=i16(4), left=i16(6);
        const cx=mapX((left+right)/2), cy=mapY((top+bot)/2);
        const rx=Math.abs(mapX(right)-mapX(left))/2, ry=Math.abs(mapY(bot)-mapY(top))/2;
        ctx.beginPath(); ctx.ellipse(cx,cy,rx,ry,0,0,Math.PI*2);
        if(curBrush.color){ ctx.fillStyle=curBrush.color; ctx.fill(); }
        ctx.strokeStyle=curPen.color; ctx.lineWidth=Math.max(1, mapLen(curPen.width,true)); ctx.stroke();
        break;
      }
      case WMF_REC.CREATEPENINDIRECT: {
        const style=u16(0), widthX=i16(2), color=wmfRgbFromColorRef(u32(6));
        createObject({type:'pen', color: style===5 ? null : color, width: widthX||1});
        break;
      }
      case WMF_REC.CREATEBRUSHINDIRECT: {
        const style=u16(0), color=wmfRgbFromColorRef(u32(2));
        createObject({type:'brush', color: style===1 ? null : color});
        break;
      }
      case WMF_REC.CREATEFONTINDIRECT: {
        const height=i16(0), weight=u16(8), italic=params[10]!==0, face=wmfReadFontFace(params,18);
        createObject({type:'font', size:Math.max(6,Math.abs(height)), italic, bold: weight>=600, family: wmfMapFontFamily(face)});
        break;
      }
      case WMF_REC.SELECTOBJECT: {
        const obj = objects[u16(0)];
        if(obj){
          if(obj.type==='pen') curPen = obj.color ? {color:obj.color,width:obj.width} : {color:'transparent',width:obj.width};
          else if(obj.type==='brush') curBrush = {color:obj.color};
          else if(obj.type==='font') curFont = obj;
        }
        break;
      }
      case WMF_REC.DELETEOBJECT: objects[u16(0)] = null; break;
      case WMF_REC.TEXTOUT: {
        const len=u16(0); let str='';
        for(let k=0;k<len;k++) str += String.fromCharCode(params[2+k]);
        const pad = len%2===0 ? len : len+1;
        // TA_UPDATECP (bit 0 của SETTEXTALIGN): MathType đặt vị trí chữ bằng MOVETO đứng
        // ngay trước đó, toạ độ (x,y) ghi kèm trong chính record này chỉ là placeholder 0.
        const useCp = (textAlign & 1) !== 0;
        drawText(str, useCp?curX:i16(2+pad+2), useCp?curY:i16(2+pad));
        break;
      }
      case WMF_REC.EXTTEXTOUT: {
        const recY=i16(0), recX=i16(2), len=u16(4), flags=u16(6);
        let so=8; if(flags & 0x6) so += 8;
        let str=''; for(let k=0;k<len;k++) str += String.fromCharCode(params[so+k]);
        so += len;
        if(len%2!==0) so += 1; // chuỗi được đệm chẵn byte trước khi tới mảng Dx
        // MathType hầu như luôn kèm mảng Dx (độ rộng từng ký tự) — 1 lệnh EXTTEXTOUT có
        // thể vẽ 2 cụm chữ cách xa nhau (vd 2 chữ "tan" của "tan(π+a)=tan a"), khoảng
        // trống ở giữa do lệnh khác (font khác) vẽ vào. Nếu vẽ nguyên chuỗi 1 lần bằng
        // fillText() sẽ dính liền chữ lại, sai hoàn toàn vị trí.
        let dx = null;
        if(params.length - so >= len*2){
          dx = [];
          for(let k=0;k<len;k++) dx.push(dv.getInt16(so+k*2, true));
        }
        const useCp = (textAlign & 1) !== 0;
        let px = useCp?curX:recX, py = useCp?curY:recY;
        if(dx){ for(let k=0;k<len;k++){ drawText(str[k], px, py); px += dx[k]; } }
        else { drawText(str, px, py); }
        if(useCp) curX = px;
        break;
      }
      default: break; // bỏ qua ESCAPE (metadata riêng của MathType) và các lệnh không dùng tới
    }
  }
}
// Chuyển thẳng 1 file .wmf (Uint8Array) thành data URL PNG, sẵn sàng chèn vào câu hỏi.
// DPI dùng để VẼ canvas (cao, cho nét chữ sắc, không phải kích thước hiện lên màn
// hình) so với DPI dùng để QUYẾT ĐỊNH kích thước hiển thị thật (khớp cỡ chữ giao
// diện — 84 được canh sao cho 1 công thức 1 dòng đơn giản cao gần bằng 1 dòng chữ
// thường; công thức có phân số/căn tự nhiên sẽ cao hơn theo đúng tỉ lệ thật của nó,
// KHÔNG bị ép về cùng 1 chiều cao như trước — đó là lỗi khiến phân số bị bóp nhỏ tí).
const WMF_RENDER_DPI = 220;
const WMF_DISPLAY_DPI = 84;
function wmfBytesToPngDataUrl(bytes){
  try{
    const {width, height, dpiScale} = wmfGetRenderSize(bytes, WMF_RENDER_DPI);
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    wmfRenderToCanvas(bytes, canvas, dpiScale);
    const display = wmfGetRenderSize(bytes, WMF_DISPLAY_DPI);
    return { dataUrl: canvas.toDataURL('image/png'), width: display.width, height: display.height };
  }catch(e){ return null; }
}
function arrayBufferToBase64(bytes){
  let binary = '';
  const chunk = 0x8000;
  for(let i=0;i<bytes.length;i+=chunk) binary += String.fromCharCode.apply(null, bytes.subarray(i, i+chunk));
  return btoa(binary);
}
// word/_rels/document.xml.rels ánh xạ r:id -> đường dẫn file thật (vd rId5 -> media/image4.wmf)
async function docxLoadRelationships(zip){
  const map = {};
  const entry = zip.file('word/_rels/document.xml.rels');
  if(!entry) return map;
  try{
    const xml = await entry.async('string');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    Array.from(doc.getElementsByTagName('Relationship')).forEach(r=>{
      map[r.getAttribute('Id')] = r.getAttribute('Target');
    });
  }catch(e){ /* không có quan hệ nào thì thôi, công thức OLE sẽ không hiện được */ }
  return map;
}
// Dò toàn bộ document.xml tìm các object công thức (w:object > v:shape > v:imagedata),
// đọc file ảnh gắn kèm (thường là .wmf) và vẽ lại thành PNG — trả về Map<r:id, dataURL>
// để docxParagraphText() tra cứu khi gặp lại đúng object đó trong từng đoạn văn.
// Kích thước hiển thị mặc định cho ảnh dán trực tiếp (PNG/JPEG/GIF, hiếm gặp — khác
// với công thức MathType/.wmf ở trên) — không có gì để suy ra cỡ chữ gốc như WMF nên
// chỉ co cho vừa 1 dòng chữ nếu ảnh gốc quá to, còn nhỏ hơn thì giữ nguyên kích thước thật.
function rasterImageDisplaySize(dataUrl, maxH){
  return new Promise(resolve=>{
    const img = new Image();
    img.onload = ()=>{
      const w = img.naturalWidth||1, h = img.naturalHeight||1;
      if(h > maxH){ resolve({width: Math.round(w*maxH/h), height: maxH}); }
      else resolve({width:w, height:h});
    };
    img.onerror = ()=> resolve({width:maxH, height:maxH});
    img.src = dataUrl;
  });
}
async function docxExtractOleEquationImages(zip, xmlDoc){
  const rels = await docxLoadRelationships(zip);
  const map = new Map(); // rId -> {dataUrl, width, height} (kích thước HIỂN THỊ, tính bằng px)
  const shapes = Array.from(xmlDoc.getElementsByTagName('v:imagedata'));
  for(const imagedata of shapes){
    const rId = imagedata.getAttribute('r:id');
    if(!rId || map.has(rId)) continue;
    const target = rels[rId];
    if(!target) continue;
    const path = 'word/' + target.replace(/^\.?\/+/, '');
    const entry = zip.file(path);
    if(!entry) continue;
    try{
      const bytes = new Uint8Array(await entry.async('arraybuffer'));
      let entryResult = null;
      if(/\.wmf$/i.test(path)){
        entryResult = wmfBytesToPngDataUrl(bytes); // đã trả về {dataUrl,width,height}
      } else if(/\.(png|jpe?g|gif)$/i.test(path)){
        const ext = path.match(/\.(\w+)$/)[1].toLowerCase().replace('jpg','jpeg');
        const dataUrl = `data:image/${ext};base64,${arrayBufferToBase64(bytes)}`;
        const size = await rasterImageDisplaySize(dataUrl, 28);
        entryResult = { dataUrl, width: size.width, height: size.height };
      }
      // .emf (metafile) hoặc định dạng khác: bỏ qua — sẽ không tự chèn được, câu chứa nó
      // vẫn được nhận diện nhưng thiếu phần công thức đó (người soạn cần bổ sung tay).
      if(entryResult && entryResult.dataUrl) map.set(rId, entryResult);
    }catch(e){ /* 1 công thức lỗi không được làm hỏng cả file */ }
  }
  return map;
}

function domFindChild(node, tag){
  return Array.from(node.childNodes||[]).find(c=>c.nodeType===1 && c.tagName===tag);
}
function domFindChildren(node, tag){
  return Array.from(node.childNodes||[]).filter(c=>c.nodeType===1 && c.tagName===tag);
}
function omlContainerText(node){
  if(!node) return '';
  let out = '';
  Array.from(node.childNodes||[]).forEach(child=>{ if(child.nodeType===1) out += omlToText(child); });
  return out;
}
// Chuyển 1 node công thức toán (Word OMML) thành LaTeX, đệ quy. Chỉ xử lý các dạng
// hay gặp trong đề thi phổ thông: phân số, căn, số mũ/chỉ số, ngoặc, tổng/tích.
function omlToText(node){
  const tag = node.tagName;
  if(tag==='m:t' || tag==='w:t') return node.textContent||'';
  if(tag==='w:br' || tag==='w:tab') return ' ';
  if(tag==='m:f'){
    const num = domFindChild(node,'m:num'), den = domFindChild(node,'m:den');
    return `\\frac{${num?omlContainerText(num):''}}{${den?omlContainerText(den):''}}`;
  }
  if(tag==='m:rad'){
    const e = domFindChild(node,'m:e'), deg = domFindChild(node,'m:deg');
    const degTxt = deg ? omlContainerText(deg).trim() : '';
    const inner = e ? omlContainerText(e) : '';
    return (degTxt && degTxt!=='2') ? `\\sqrt[${degTxt}]{${inner}}` : `\\sqrt{${inner}}`;
  }
  if(tag==='m:sSup'){
    const e = domFindChild(node,'m:e'), sup = domFindChild(node,'m:sup');
    return `{${e?omlContainerText(e):''}}^{${sup?omlContainerText(sup):''}}`;
  }
  if(tag==='m:sSub'){
    const e = domFindChild(node,'m:e'), sub = domFindChild(node,'m:sub');
    return `{${e?omlContainerText(e):''}}_{${sub?omlContainerText(sub):''}}`;
  }
  if(tag==='m:sSubSup'){
    const e = domFindChild(node,'m:e'), sub = domFindChild(node,'m:sub'), sup = domFindChild(node,'m:sup');
    return `{${e?omlContainerText(e):''}}_{${sub?omlContainerText(sub):''}}^{${sup?omlContainerText(sup):''}}`;
  }
  if(tag==='m:d'){
    const dPr = domFindChild(node,'m:dPr');
    let beg='(', end=')';
    if(dPr){
      const begEl = domFindChild(dPr,'m:begChr'), endEl = domFindChild(dPr,'m:endChr');
      if(begEl){ const v = begEl.getAttribute('m:val'); if(v!==null) beg = v; }
      if(endEl){ const v = endEl.getAttribute('m:val'); if(v!==null) end = v; }
    }
    // KaTeX cần \left/\right đi kèm 1 ký hiệu ngoặc hợp lệ — chuỗi rỗng (không hiện
    // ngoặc, kiểu OOXML) thì dùng "." (dấu chấm ẩn) theo đúng quy ước LaTeX.
    beg = beg || '.'; end = end || '.';
    return `\\left${beg}${domFindChildren(node,'m:e').map(omlContainerText).join(', ')}\\right${end}`;
  }
  if(tag==='m:nary'){
    const naryPr = domFindChild(node,'m:naryPr');
    let chr='∑';
    if(naryPr){ const chrEl = domFindChild(naryPr,'m:chr'); if(chrEl){ const v=chrEl.getAttribute('m:val'); if(v) chr=v; } }
    const cmd = {'∑':'\\sum', '∫':'\\int', '∏':'\\prod'}[chr] || chr;
    const sub = domFindChild(node,'m:sub'), sup = domFindChild(node,'m:sup'), e = domFindChild(node,'m:e');
    return `${cmd}${sub?'_{'+omlContainerText(sub)+'}':''}${sup?'^{'+omlContainerText(sup)+'}':''}{${e?omlContainerText(e):''}}`;
  }
  if(tag==='m:bar'){ const e = domFindChild(node,'m:e'); return `\\overline{${e?omlContainerText(e):''}}`; }
  if(tag==='m:acc'){ const e = domFindChild(node,'m:e'); return omlContainerText(e); }
  if(/Pr$/.test(tag)) return ''; // các thẻ *Pr chỉ là định dạng (font/màu...), bỏ qua
  return omlContainerText(node); // container khác (m:r, m:num, m:den, m:e, m:sub, m:sup, m:deg...): gộp con
}

// Text của 1 đoạn <w:p>, thay riêng phần công thức toán bằng $...$ (LaTeX, KaTeX vẽ lại
// đúng như bản Word) — chữ thường xung quanh giữ nguyên, không đụng vào. oleMap (nếu có)
// là Map<r:id, dataURL PNG> đã dựng sẵn cho các công thức kiểu cũ (MathType/OLE, xem phía
// trên) — gặp đúng object đó thì chèn {{IMG:...}} thay vì bỏ trống.
function docxParagraphText(pNode, oleMap){
  let text = '';
  function walk(n){
    if(n.nodeType!==1) return;
    if(n.tagName==='m:oMath'){ const latex = omlToText(n).trim(); if(latex) text += '$' + latex + '$'; return; }
    if(n.tagName==='w:object'){
      const imagedata = n.getElementsByTagName ? n.getElementsByTagName('v:imagedata')[0] : null;
      const rId = imagedata && imagedata.getAttribute('r:id');
      const img = rId && oleMap && oleMap.get(rId);
      // Kèm sẵn kích thước HIỂN THỊ (W x H, px) ngay trong marker — để lúc vẽ ra <img>
      // không phải đoán cỡ bằng CSS cố định (đó là lỗi khiến phân số bị bóp nhỏ tí trước
      // đây: ép mọi ảnh về cùng 1 chiều cao bất kể ảnh 1 dòng hay phân số 2 tầng).
      if(img) text += '{{IMG:' + img.width + 'x' + img.height + '|' + img.dataUrl + '}}';
      return; // không đệ quy tiếp — tránh lẫn chữ mô tả/fallback bên trong object
    }
    if(n.tagName==='w:t'){ text += n.textContent; return; }
    if(n.tagName==='w:tab'){ text += ' '; return; }
    if(n.tagName==='w:br' || n.tagName==='w:cr'){ text += ' '; return; }
    Array.from(n.childNodes||[]).forEach(walk);
  }
  Array.from(pNode.childNodes||[]).forEach(walk);
  return text.replace(/\s+/g,' ').trim();
}

// Đọc toàn bộ word/document.xml thành 1 danh sách "khối" theo đúng thứ tự trong file:
// đoạn văn bản thường ({type:'p', text}) hoặc 1 hàng của bảng ({type:'tr', cells:[...]}) —
// bảng dùng cho các phương án A/B/C/D và bảng Đúng-Sai (mỗi ô là 1 cell riêng).
function docxExtractBlocks(xmlDoc, oleMap){
  const body = xmlDoc.getElementsByTagName('w:body')[0];
  const blocks = [];
  if(!body) return blocks;
  Array.from(body.childNodes).forEach(child=>{
    if(child.nodeType!==1) return;
    if(child.tagName==='w:p'){
      const t = docxParagraphText(child, oleMap);
      if(t) blocks.push({type:'p', text:t});
    } else if(child.tagName==='w:tbl'){
      Array.from(child.childNodes).filter(c=>c.nodeType===1 && c.tagName==='w:tr').forEach(tr=>{
        const cells = Array.from(tr.childNodes).filter(c=>c.nodeType===1 && c.tagName==='w:tc').map(tc=>{
          const ps = Array.from(tc.childNodes).filter(c=>c.nodeType===1 && c.tagName==='w:p').map(p=>docxParagraphText(p, oleMap)).filter(Boolean);
          return ps.join(' ');
        });
        if(cells.some(Boolean)) blocks.push({type:'tr', cells});
      });
    }
  });
  return blocks;
}

async function docxFileToBlocks(file){
  if(typeof JSZip === 'undefined') throw new Error('Chưa tải được thư viện đọc file — kiểm tra kết nối mạng rồi thử lại');
  let zip;
  try{
    zip = await JSZip.loadAsync(await file.arrayBuffer());
  }catch(e){
    throw new Error('Không mở được file — hãy chắc chắn đây là file .docx (Word), không phải .doc cũ hoặc PDF');
  }
  const entry = zip.file('word/document.xml');
  if(!entry) throw new Error('File này không đúng định dạng .docx (Word)');
  const xml = await entry.async('string');
  const xmlDoc = new DOMParser().parseFromString(xml, 'application/xml');
  if(xmlDoc.getElementsByTagName('parsererror')[0]) throw new Error('Không đọc được nội dung file (lỗi định dạng)');
  const oleMap = await docxExtractOleEquationImages(zip, xmlDoc);
  return docxExtractBlocks(xmlDoc, oleMap);
}

/* ---------------- TÁCH 3 PHẦN + NHẬN DIỆN TỪNG CÂU ----------------
   Dựa theo đúng khuôn mẫu "PHẦN I. TRẮC NGHIỆM / PHẦN II. ĐÚNG-SAI / PHẦN III. TRẢ LỜI
   NGẮN" mà app này dùng khi soạn bài kiểm tra (xem renderTestManager). Đáp án ghi ngay
   sau mỗi câu theo dạng "ĐA:A" (trắc nghiệm), "ĐA:Đ Đ S Đ" (đúng-sai), "ĐA:<đáp án>"
   (trả lời ngắn) — đúng với thói quen soạn đề phổ biến. */
const FI_Q_START_RE = /^\s*(?:Câu|Cau|Question)\s*(\d+)\s*[:.\)]?\s*(.*)$/i;
const FI_OPT_RE = /^\s*([A-Da-d])[.\):]\s*(.+)$/;
const FI_ANS_MCQ_RE = /^\s*(?:Đáp\s*án\s*(?:đúng)?|Dap\s*an|ĐA|DA|Answer|Correct)\b\s*[:.]?\s*([A-Da-d])\s*\.?\s*$/i;
const FI_ANS_TF_RE = /^\s*(?:Đáp\s*án\s*(?:đúng)?|Dap\s*an|ĐA|DA|Answer|Correct)\b\s*[:.]?\s*((?:[ĐSđs]\s*){2,4})\s*$/i;
const FI_ANS_TEXT_RE = /^\s*(?:Đáp\s*án\s*(?:đúng)?|Dap\s*an|ĐA|DA|Answer|Correct)\b\s*[:.]?\s*(.+)$/i;
const FI_SEC1_RE = /PHẦN\s*I\b|TRẮC\s*NGHIỆM\s*KHÁCH\s*QUAN/i;
const FI_SEC2_RE = /PHẦN\s*II\b|CÂU\s*HỎI\s*ĐÚNG/i;
const FI_SEC3_RE = /PHẦN\s*III\b|TRẢ\s*LỜI\s*NGẮN/i;

function splitIntoSections(blocks){
  const sections = {1:[], 2:[], 3:[]};
  let cur = 0;
  blocks.forEach(b=>{
    const headerText = b.type==='p' ? b.text : (b.cells.length===1 ? b.cells[0] : '');
    if(headerText){
      if(FI_SEC1_RE.test(headerText)){ cur=1; return; }
      if(FI_SEC2_RE.test(headerText)){ cur=2; return; }
      if(FI_SEC3_RE.test(headerText)){ cur=3; return; }
    }
    if(cur>0) sections[cur].push(b);
  });
  // Không tìm thấy tiêu đề PHẦN nào (file soạn khác khuôn) — coi cả file là phần trắc
  // nghiệm, giống kiểu "Dán nhanh nhiều câu" đã có sẵn.
  if(sections[1].length===0 && sections[2].length===0 && sections[3].length===0){
    sections[1] = blocks;
  }
  return sections;
}

function parseMCQBlocks(blocks){
  const questions = [], warnings = [];
  let cur = null;
  function finalize(){
    if(!cur) return;
    const opts = ['A','B','C','D'].map(k=>cur.options[k]);
    if(cur.prompt && opts.every(Boolean) && cur.answer && 'ABCD'.includes(cur.answer)){
      questions.push({ prompt: cur.prompt, options: opts, correctIndex: 'ABCD'.indexOf(cur.answer) });
    } else {
      warnings.push(`Trắc nghiệm — Câu ${cur.num||'?'}: thiếu phương án hoặc đáp án, đã bỏ qua`);
    }
    cur = null;
  }
  blocks.forEach(b=>{
    if(b.type==='p'){
      const qm = b.text.match(FI_Q_START_RE);
      const am = b.text.match(FI_ANS_MCQ_RE);
      if(qm){ finalize(); cur = { num:qm[1], prompt:qm[2]||'', options:{}, answer:null }; }
      else if(am && cur){ cur.answer = am[1].toUpperCase(); }
      else if(cur && Object.keys(cur.options).length===0){ cur.prompt = (cur.prompt?cur.prompt+' ':'') + b.text; }
    } else if(b.type==='tr' && cur){
      b.cells.forEach(cellText=>{
        const om = cellText.match(FI_OPT_RE);
        if(om && Object.keys(cur.options).length<4) cur.options[om[1].toUpperCase()] = om[2].trim();
      });
    }
  });
  finalize();
  return {questions, warnings};
}

function parseTrueFalseBlocks(blocks){
  const questions = [], warnings = [];
  let cur = null;
  function finalize(){
    if(!cur) return;
    const items = cur.items;
    if(cur.prompt && items.length===4 && items.every(it=>it.text) && items.every(it=>it.correct!==null)){
      questions.push({ prompt: cur.prompt, items: items.map(it=>({text:it.text, correct:it.correct})) });
    } else {
      warnings.push(`Đúng/Sai — Câu ${cur.num||'?'}: thiếu ý a/b/c/d hoặc đáp án, đã bỏ qua`);
    }
    cur = null;
  }
  blocks.forEach(b=>{
    if(b.type==='p'){
      const qm = b.text.match(FI_Q_START_RE);
      const tfm = b.text.match(FI_ANS_TF_RE);
      if(qm){ finalize(); cur = { num:qm[1], prompt:qm[2]||'', items: [] }; }
      else if(tfm && cur){
        tfm[1].replace(/\s+/g,'').split('').forEach((ch,i)=>{ if(cur.items[i]) cur.items[i].correct = /^[Đđ]$/.test(ch); });
      } else if(cur && cur.items.length===0){ cur.prompt = (cur.prompt?cur.prompt+' ':'') + b.text; }
    } else if(b.type==='tr' && cur){
      if(b.cells[0] && /^[a-d]\)/i.test(b.cells[0].trim())){
        cur.items.push({ text: (b.cells[1]||'').trim(), correct: null });
      }
    }
  });
  finalize();
  return {questions, warnings};
}

function parseShortAnswerBlocks(blocks){
  const questions = [], warnings = [];
  let cur = null;
  function finalize(){
    if(!cur) return;
    if(cur.prompt && cur.answer){ questions.push({ prompt: cur.prompt, accepted: [cur.answer] }); }
    else { warnings.push(`Trả lời ngắn — Câu ${cur.num||'?'}: thiếu đề bài hoặc đáp án, đã bỏ qua`); }
    cur = null;
  }
  blocks.forEach(b=>{
    if(b.type!=='p') return;
    const qm = b.text.match(FI_Q_START_RE);
    const am = b.text.match(FI_ANS_TEXT_RE);
    if(qm){ finalize(); cur = { num:qm[1], prompt:qm[2]||'', answer:null }; }
    else if(am && cur && !cur.answer){ cur.answer = am[1].trim(); }
    else if(cur && !cur.answer){ cur.prompt = (cur.prompt?cur.prompt+' ':'') + b.text; }
  });
  finalize();
  return {questions, warnings};
}

function parseFullTestDocx(blocks){
  const sections = splitIntoSections(blocks);
  const mcq = parseMCQBlocks(sections[1]);
  const tf = parseTrueFalseBlocks(sections[2]);
  const sa = parseShortAnswerBlocks(sections[3]);
  return {
    mcq: mcq.questions, tf: tf.questions, sa: sa.questions,
    warnings: [...mcq.warnings, ...tf.warnings, ...sa.warnings]
  };
}

/* ---------------- GIAO DIỆN ----------------
   Nút bấm mở file (label bọc <input type="file"> ẩn) nằm trong renderTestEditor()
   ở 17-soan-bai-kiem-tra.js, ngay cạnh nút "Dán nhanh nhiều câu". */
async function handleFileImportPick(file){
  fileImportOpen = { status:'busy', fileName: file.name };
  render();
  try{
    const blocks = await docxFileToBlocks(file);
    const result = parseFullTestDocx(blocks);
    const total = result.mcq.length + result.tf.length + result.sa.length;
    if(total===0){
      fileImportOpen = { status:'error', fileName: file.name,
        message: 'Không nhận diện được câu nào — kiểm tra lại file có đúng khuôn "PHẦN I/II/III" và đáp án dạng "ĐA:..." không.' };
    } else {
      fileImportOpen = {
        status:'preview', fileName: file.name,
        mcq: result.mcq, tf: result.tf, sa: result.sa, warnings: result.warnings,
        includeMcq: result.mcq.length>0, includeTf: result.tf.length>0, includeSa: result.sa.length>0,
        busy:false, error:''
      };
    }
  }catch(e){
    fileImportOpen = { status:'error', fileName: file.name, message: e.message || 'Đọc file thất bại' };
  }
  render();
}

async function submitFileImport(){
  const f = fileImportOpen;
  f.busy = true; f.error = ''; render();
  let added = 0;
  try{
    if(f.includeMcq){
      for(const q of f.mcq){
        const data = { options: q.options, correctIndex: q.correctIndex };
        const res = await authorizedRequest('/tests/questions/add', { testId: testEditorOpen.id, type:'mcq', prompt:q.prompt, imageData:null, data });
        testEditorOpen.questions.push({ id:res.id, type:'mcq', prompt:q.prompt, imageData:null, data, orderIndex:res.orderIndex });
        added++;
      }
    }
    if(f.includeTf){
      for(const q of f.tf){
        const data = { items: q.items };
        const res = await authorizedRequest('/tests/questions/add', { testId: testEditorOpen.id, type:'true_false', prompt:q.prompt, imageData:null, data });
        testEditorOpen.questions.push({ id:res.id, type:'true_false', prompt:q.prompt, imageData:null, data, orderIndex:res.orderIndex });
        added++;
      }
    }
    if(f.includeSa){
      for(const q of f.sa){
        const data = { accepted: q.accepted };
        const res = await authorizedRequest('/tests/questions/add', { testId: testEditorOpen.id, type:'short_answer', prompt:q.prompt, imageData:null, data });
        testEditorOpen.questions.push({ id:res.id, type:'short_answer', prompt:q.prompt, imageData:null, data, orderIndex:res.orderIndex });
        added++;
      }
    }
    const idx = TESTS.findIndex(t=>t.id===testEditorOpen.id);
    if(idx>=0) TESTS[idx].questionCount = testEditorOpen.questions.length;
    fileImportOpen = null;
    toast(`Đã thêm ${added} câu từ file ✓` + (f.warnings.length ? ` (bỏ qua ${f.warnings.length} câu không nhận diện được)` : ''));
  }catch(e){
    f.error = (added>0 ? `Đã thêm ${added} câu thì gặp lỗi: ` : 'Lỗi: ') + (e.message||'Thêm câu hỏi thất bại');
    f.busy = false;
  }
  render();
}

function renderFileImportModal(){
  const overlay = document.createElement('div');
  overlay.className = 'modal-backdrop';
  const canClose = fileImportOpen.status!=='busy' && !(fileImportOpen.busy);
  overlay.onclick = (e)=>{ if(e.target===overlay && canClose){ fileImportOpen=null; render(); } };

  const card = document.createElement('div');
  card.className = 'modal-card';
  card.innerHTML = `<div class="modal-title display">📎 Nhập đề từ file Word</div>`;

  if(fileImportOpen.status==='busy'){
    const p = document.createElement('div');
    p.className = 'tr-sub';
    p.style.margin = '6px 0 4px';
    p.textContent = `Đang đọc "${fileImportOpen.fileName}"…`;
    card.appendChild(p);
  } else if(fileImportOpen.status==='error'){
    const p = document.createElement('div');
    p.style.color = 'var(--coral)'; p.style.fontSize = '13px'; p.style.lineHeight = '1.6'; p.style.margin = '6px 0 4px';
    p.textContent = fileImportOpen.message;
    card.appendChild(p);
    const btn = document.createElement('button');
    btn.className = 'save-btn'; btn.style.marginTop = '16px'; btn.textContent = 'Đóng';
    btn.onclick = ()=>{ fileImportOpen=null; render(); };
    card.appendChild(btn);
  } else if(fileImportOpen.status==='preview'){
    const f = fileImportOpen;
    const help = document.createElement('div');
    help.className = 'tr-sub'; help.style.marginBottom = '12px';
    help.textContent = `Đã đọc "${f.fileName}" — chọn phần muốn thêm vào đề:`;
    card.appendChild(help);

    const rows = [
      ['includeMcq', `Phần I — Trắc nghiệm (${f.mcq.length} câu)`, f.mcq.length],
      ['includeTf', `Phần II — Đúng/Sai (${f.tf.length} câu)`, f.tf.length],
      ['includeSa', `Phần III — Trả lời ngắn (${f.sa.length} câu)`, f.sa.length],
    ];
    rows.forEach(([key,label,count])=>{
      if(count===0) return;
      const row = document.createElement('label');
      row.style.cssText = 'display:flex; align-items:center; gap:10px; padding:10px 0; font-size:14px; cursor:pointer;';
      const cb = document.createElement('input');
      cb.type = 'checkbox'; cb.checked = f[key];
      cb.onchange = ()=>{ f[key] = cb.checked; render(); };
      row.appendChild(cb);
      const span = document.createElement('span'); span.textContent = label;
      row.appendChild(span);
      card.appendChild(row);
    });

    if(f.warnings.length){
      const warnBox = document.createElement('div');
      warnBox.style.cssText = 'margin-top:8px; font-size:12px; color:var(--ink-faint); line-height:1.6;';
      warnBox.textContent = `⚠ ${f.warnings.length} câu không nhận diện được đầy đủ, sẽ không được thêm: ` + f.warnings.slice(0,4).join('; ') + (f.warnings.length>4 ? '…' : '');
      card.appendChild(warnBox);
    }

    if(f.error){
      const errBox = document.createElement('div');
      errBox.style.color = 'var(--coral)'; errBox.style.fontSize = '12px'; errBox.style.margin = '10px 0 0';
      errBox.textContent = f.error;
      card.appendChild(errBox);
    }

    const btnRow = document.createElement('div');
    btnRow.style.display = 'flex'; btnRow.style.gap = '8px'; btnRow.style.marginTop = '16px';

    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'save-btn secondary-btn';
    cancelBtn.style.margin = '0'; cancelBtn.style.flex = '1';
    cancelBtn.textContent = 'Huỷ'; cancelBtn.disabled = f.busy;
    cancelBtn.onclick = ()=>{ fileImportOpen=null; render(); };
    btnRow.appendChild(cancelBtn);

    const totalSelected = (f.includeMcq?f.mcq.length:0) + (f.includeTf?f.tf.length:0) + (f.includeSa?f.sa.length:0);
    const addBtn = document.createElement('button');
    addBtn.className = 'save-btn';
    addBtn.style.margin = '0'; addBtn.style.flex = '2';
    addBtn.textContent = f.busy ? 'Đang thêm…' : `+ Thêm ${totalSelected} câu vào đề`;
    addBtn.disabled = f.busy || totalSelected===0;
    addBtn.onclick = submitFileImport;
    btnRow.appendChild(addBtn);

    card.appendChild(btnRow);
  }

  overlay.appendChild(card);
  return overlay;
}

/* 27-tu-vung-anh.js — Tab "Từ vựng Anh": kho từ vựng tiếng Anh RIÊNG, tách hẳn khỏi
   cây bộ thẻ ở Trang chủ (không lẫn vào DATA.cards/subjects, có tab + màn hình
   riêng). Vẫn ôn theo đúng thuật toán lặp lại ngắt quãng và dùng chung
   grade()/recordXpAndStreak() với thẻ thường, nên ôn từ vựng vẫn cộng chung
   XP/streak/huy hiệu với phần còn lại của app. */

/* ---------------- dữ liệu + tiện ích ---------------- */
// Đảm bảo DATA.vocab luôn là mảng và mỗi từ có đủ trường SRS mặc định — kể cả
// dữ liệu cũ (trước khi tính năng này tồn tại) hoặc dữ liệu đồng bộ từ máy khác.
function normalizeVocab(){
  if(!Array.isArray(DATA.vocab)) DATA.vocab = [];
  if(!Array.isArray(DATA.vocabTopics)) DATA.vocabTopics = [];
  if(!Array.isArray(DATA.wordFamilies)) DATA.wordFamilies = [];
  DATA.vocab.forEach(w=>{
    if(w.ease===undefined) w.ease = 2.5;
    if(w.interval===undefined) w.interval = 0;
    if(w.reps===undefined) w.reps = 0;
    if(w.due===undefined) w.due = Date.now();
    if(w.ipa===undefined) w.ipa = '';
    if(w.pos===undefined) w.pos = '';
    if(w.example===undefined) w.example = '';
    if(w.meaningEn===undefined) w.meaningEn = '';
    if(w.mnemonic===undefined) w.mnemonic = '';
    if(w.topicId===undefined) w.topicId = null;
    if(w.familyId===undefined) w.familyId = null;
    if(!Array.isArray(w.collocations)) w.collocations = [];
  });
  // Đảm bảo mọi chủ đề đều có parentId (null = chủ đề gốc) — cho dữ liệu cũ
  // lưu từ trước khi có chủ đề con.
  DATA.vocabTopics.forEach(t=>{ if(t.parentId===undefined) t.parentId = null; });
}
// Số từ MỚI (chưa học lần nào) được mở mỗi ngày. Có hàng nghìn từ cùng lúc
// "đến hạn" thì số đếm gần như không nhúc nhích dù đã học xong cả buổi — nên
// chỉ mở dần từng đợt từ mới mỗi ngày, còn từ đã học thì đến hạn là ôn lại.
function vocabNewLimit(){
  const n = Number(DATA.settings && DATA.settings.vocabNewPerDay);
  return Number.isFinite(n) && n>=0 ? n : 20;
}
// Mức ôn tối đa mỗi ngày (0 = không giới hạn). Từ đã ôn hôm nay mà đến hạn lại (bậc phút)
// không bị tính vào hạn mức; phần quá hạn vượt mức được giữ lại cho các ngày sau.
function vocabReviewCap(){
  const n = Number(DATA.settings && DATA.settings.vocabReviewCap);
  return Number.isFinite(n) && n >= 0 ? n : 150;
}
// Độ ưu tiên ôn (số nhỏ = ôn trước): từ đang học ngắn hạn trước, rồi từ quá hạn nhiều
// nhất SO VỚI khoảng ôn của nó (từ khoảng ngắn mà trễ thì dễ quên hơn từ khoảng dài).
function reviewPriority(w, now){
  if(typeof w.learnStep === 'number') return -1e12 + w.due;
  const intervalDays = Math.max(0.5, w.interval || 1);
  return -((now - w.due) / 86400000) / intervalDays;
}
function vocabStats(){
  const now = Date.now(), today = todayKey(), t0 = startOfTodayMs(), tomorrowMs = startOfTomorrowMs();
  const doneToday = [], others = [], fresh = [];
  let newToday = 0, reviewedToday = 0, todayTotal = 0;
  DATA.vocab.forEach(w=>{
    const seen = w.lastReview!==undefined || w.reps>0;
    if(w.firstSeen && dateKey(new Date(w.firstSeen))===today) newToday++;
    const touchedToday = w.lastReview !== undefined && w.lastReview >= t0;
    if(touchedToday) reviewedToday++;
    if(seen && w.due < tomorrowMs) todayTotal++;   // mọi từ đã học đến hạn trong cả ngày hôm nay
    if(!vocabIsDue(w, now)) return;
    if(!seen){ fresh.push(w); return; }
    (touchedToday ? doneToday : others).push(w);
  });
  doneToday.sort((a,b)=>a.due-b.due);
  others.sort((a,b)=>reviewPriority(a, now) - reviewPriority(b, now));
  const cap = vocabReviewCap();
  const keep = cap > 0 ? Math.max(0, cap - reviewedToday) : others.length;
  const shown = others.slice(0, keep);
  const newLeft = Math.max(0, vocabNewLimit()-newToday);
  const review = doneToday.concat(shown);
  const learningCount = review.filter(w=>typeof w.learnStep === 'number' || !((w.reps||0) > 0)).length;
  return { review, newWords: fresh.slice(0,newLeft), newTotal: fresh.length,
           hidden: others.length - shown.length, totalDue: doneToday.length + others.length,
           todayTotal, learningCount, reviewCount: review.length - learningCount, reviewedToday, cap };
}
function dueVocab(){
  const s = vocabStats();
  return s.review.concat(s.newWords);
}
let _vocabIdCache = { arr:null, len:-1, map:null };
function vocabById(id){
  const arr = DATA.vocab;
  if(_vocabIdCache.arr !== arr || _vocabIdCache.len !== arr.length){
    _vocabIdCache = { arr, len: arr.length, map: new Map(arr.map(w=>[w.id, w])) };
  }
  const w = _vocabIdCache.map.get(id);
  // chốt chặn: nếu có từ bị đổi id/thay thế mà cache chưa kịp biết thì tra thẳng
  return (w && w.id===id) ? w : arr.find(x=>x.id===id);
}
function vocabTopicById(id){ return DATA.vocabTopics.find(t=>t.id===id); }
// Số từ của MỌI chủ đề (gồm cả chủ đề con) tính 1 lượt duy nhất — trước đây mỗi
// chủ đề lại quét lại cả kho từ nên số chủ đề × số từ làm màn Từ vựng chậm hẳn.
let _vocabTopicCounts = null;
function computeVocabTopicCounts(){
  const direct = new Map();
  DATA.vocab.forEach(w=>{ if(w.topicId) direct.set(w.topicId, (direct.get(w.topicId)||0)+1); });
  const memo = new Map();
  const total = (id)=>{
    if(memo.has(id)) return memo.get(id);
    memo.set(id, 0); // chặn vòng lặp nếu dữ liệu chủ đề bị lỗi
    let n = direct.get(id)||0;
    childVocabTopics(id).forEach(c=>{ n += total(c.id); });
    memo.set(id, n);
    return n;
  };
  DATA.vocabTopics.forEach(t=>total(t.id));
  return memo;
}
function childVocabTopics(parentId){
  return DATA.vocabTopics.filter(t => (t.parentId||null) === (parentId||null));
}
// Chính chủ đề này + toàn bộ chủ đề con/cháu bên trong nó — dùng để lọc
// danh sách từ (chọn 1 chủ đề cha thì gồm luôn từ ở các chủ đề con) và để
// xoá theo cả nhánh.
function vocabTopicSubtreeIds(id){
  const ids = [id];
  childVocabTopics(id).forEach(c => ids.push(...vocabTopicSubtreeIds(c.id)));
  return ids;
}
// Đường dẫn từ chủ đề gốc → chủ đề này, ví dụ ["Du lịch", "Khách sạn"] —
// dùng để hiển thị breadcrumb trong danh sách từ.
function vocabTopicPath(id){
  const path = [];
  let cur = vocabTopicById(id);
  while(cur){ path.unshift(cur); cur = cur.parentId ? vocabTopicById(cur.parentId) : null; }
  return path;
}
// Xoá 1 chủ đề TỪ VỰNG cùng toàn bộ chủ đề con bên trong nó — KHÔNG xoá các
// từ đang gắn những chủ đề đó, chỉ gỡ nhãn (chuyển về "Chưa phân loại") vì
// xoá nhầm chủ đề không nên làm mất từ đã học.
function deleteVocabTopic(id){
  const set = new Set(vocabTopicSubtreeIds(id));
  DATA.vocabTopics = DATA.vocabTopics.filter(t=>!set.has(t.id));
  DATA.vocab.forEach(w=>{ if(w.topicId && set.has(w.topicId)) w.topicId = null; });
}

/* ---------------- họ từ (word family) ---------------- */
// Một "họ từ" gom các dạng biến thể của cùng 1 gốc nghĩa (vd: beauty (n.) —
// beautiful (adj.) — beautifully (adv.)) lại với nhau, để lúc ôn 1 từ trong
// họ thì thấy được cả các dạng còn lại — mỗi từ vẫn là 1 thẻ SRS riêng
// (lịch ôn riêng), chỉ dùng chung 1 familyId để nối với nhau, không phân
// cấp cha/con như chủ đề.
function wordFamilyById(id){ return DATA.wordFamilies.find(f=>f.id===id); }
function allWordFamiliesSorted(){
  return DATA.wordFamilies.slice().sort((a,b)=>a.name.localeCompare(b.name,'vi'));
}
// Các từ khác (không tính chính từ excludeId) đang cùng 1 họ, sắp theo loại
// từ rồi theo thứ tự chữ cái cho dễ nhìn (danh từ trước, rồi động từ...).
const POS_SORT_ORDER = {'n.':0,'v.':1,'adj.':2,'adv.':3};
function wordsInFamily(familyId, excludeId){
  return DATA.vocab
    .filter(w=>w.familyId===familyId && w.id!==excludeId)
    .sort((a,b)=>{
      const pa = POS_SORT_ORDER[a.pos] ?? 9, pb = POS_SORT_ORDER[b.pos] ?? 9;
      return pa!==pb ? pa-pb : a.word.localeCompare(b.word);
    });
}
// Xoá 1 họ từ — KHÔNG xoá các từ đang thuộc họ đó, chỉ gỡ nhãn (familyId
// về null) vì xoá nhầm họ từ không nên làm mất từ đã học, giống hệt cách
// xoá chủ đề ở trên.
function deleteWordFamily(id){
  DATA.wordFamilies = DATA.wordFamilies.filter(f=>f.id!==id);
  DATA.vocab.forEach(w=>{ if(w.familyId===id) w.familyId = null; });
}
// Danh sách phẳng toàn bộ cây chủ đề theo thứ tự duyệt trước (parent trước
// con), kèm "độ sâu" để hiển thị thụt lề trong <select>/danh sách chip.
function flattenVocabTopics(parentId, depth){
  depth = depth || 0;
  let out = [];
  childVocabTopics(parentId).forEach(t=>{
    out.push({ topic: t, depth });
    out = out.concat(flattenVocabTopics(t.id, depth+1));
  });
  return out;
}

/* ---------------- collocation (cụm từ hay đi kèm) ---------------- */
// Ngân hàng collocation dựng sẵn, chọn lọc các cụm rất hay gặp trong đề thi
// THPT (v + n, adj + n...). Khi người dùng gõ 1 từ trùng với 1 từ trong cụm
// (vd gõ "make" hoặc gõ "decision") thì các cụm liên quan sẽ hiện ra thành
// chip để bấm thêm nhanh, không cần gõ tay + tra nghĩa lại từ đầu.
const COLLOCATION_BANK = [
  {phrase:'make a decision', meaning:'đưa ra quyết định'},
  {phrase:'make an effort', meaning:'nỗ lực'},
  {phrase:'make progress', meaning:'tiến bộ'},
  {phrase:'make a difference', meaning:'tạo ra sự khác biệt'},
  {phrase:'make a mistake', meaning:'mắc lỗi'},
  {phrase:'make a contribution', meaning:'đóng góp'},
  {phrase:'make a suggestion', meaning:'đề xuất'},
  {phrase:'make friends', meaning:'kết bạn'},
  {phrase:'make money', meaning:'kiếm tiền'},
  {phrase:'make an impression', meaning:'gây ấn tượng'},
  {phrase:'make sense', meaning:'có ý nghĩa, hợp lý'},
  {phrase:'make an appointment', meaning:'hẹn gặp'},
  {phrase:'make up your mind', meaning:'quyết định (dứt khoát)'},
  {phrase:'do homework', meaning:'làm bài tập về nhà'},
  {phrase:'do research', meaning:'làm nghiên cứu'},
  {phrase:'do damage', meaning:'gây thiệt hại'},
  {phrase:'do a favor', meaning:'giúp một việc'},
  {phrase:'do exercise', meaning:'tập thể dục'},
  {phrase:'do business', meaning:'kinh doanh'},
  {phrase:'do harm', meaning:'gây hại'},
  {phrase:'do your best', meaning:'cố gắng hết sức'},
  {phrase:'take a break', meaning:'nghỉ giải lao'},
  {phrase:'take a risk', meaning:'chấp nhận rủi ro'},
  {phrase:'take responsibility', meaning:'chịu trách nhiệm'},
  {phrase:'take advantage of', meaning:'tận dụng'},
  {phrase:'take place', meaning:'diễn ra'},
  {phrase:'take part in', meaning:'tham gia vào'},
  {phrase:'take action', meaning:'hành động'},
  {phrase:'take care of', meaning:'chăm sóc'},
  {phrase:'take notice of', meaning:'chú ý đến'},
  {phrase:'take an exam', meaning:'thi'},
  {phrase:'take time off', meaning:'nghỉ phép'},
  {phrase:'have a chance', meaning:'có cơ hội'},
  {phrase:'have an effect on', meaning:'có tác động đến'},
  {phrase:'have a look', meaning:'nhìn qua'},
  {phrase:'have an argument', meaning:'tranh cãi'},
  {phrase:'have a rest', meaning:'nghỉ ngơi'},
  {phrase:'have difficulty', meaning:'gặp khó khăn'},
  {phrase:'have an impact on', meaning:'có ảnh hưởng đến'},
  {phrase:'get married', meaning:'kết hôn'},
  {phrase:'get divorced', meaning:'ly hôn'},
  {phrase:'get lost', meaning:'bị lạc'},
  {phrase:'get in touch with', meaning:'liên lạc với'},
  {phrase:'get rid of', meaning:'loại bỏ'},
  {phrase:'get used to', meaning:'quen với'},
  {phrase:'get on well with', meaning:'hòa thuận với'},
  {phrase:'give a presentation', meaning:'thuyết trình'},
  {phrase:'give advice', meaning:'đưa ra lời khuyên'},
  {phrase:'give birth to', meaning:'sinh con'},
  {phrase:'give priority to', meaning:'ưu tiên'},
  {phrase:'pay attention to', meaning:'chú ý đến'},
  {phrase:'pay a visit', meaning:'đi thăm'},
  {phrase:'pay a compliment', meaning:'khen ngợi'},
  {phrase:'pay tribute to', meaning:'tôn vinh'},
  {phrase:'pay off', meaning:'đem lại kết quả tốt'},
  {phrase:'keep in touch', meaning:'giữ liên lạc'},
  {phrase:'keep a diary', meaning:'viết nhật ký'},
  {phrase:'keep fit', meaning:'giữ dáng, giữ sức khoẻ'},
  {phrase:'keep an eye on', meaning:'trông chừng'},
  {phrase:'keep a promise', meaning:'giữ lời hứa'},
  {phrase:'catch a cold', meaning:'bị cảm'},
  {phrase:'catch fire', meaning:'bốc cháy'},
  {phrase:"catch someone's attention", meaning:'thu hút sự chú ý'},
  {phrase:'break a record', meaning:'phá kỷ lục'},
  {phrase:'break the law', meaning:'vi phạm pháp luật'},
  {phrase:'break a habit', meaning:'từ bỏ thói quen'},
  {phrase:'break the ice', meaning:'phá vỡ sự ngượng ngùng'},
  {phrase:'come true', meaning:'trở thành hiện thực'},
  {phrase:'come across', meaning:'tình cờ gặp/tìm thấy'},
  {phrase:'come up with', meaning:'nghĩ ra'},
  {phrase:'come into effect', meaning:'có hiệu lực'},
  {phrase:'run a business', meaning:'điều hành kinh doanh'},
  {phrase:'run out of', meaning:'hết, cạn kiệt'},
  {phrase:'run a risk', meaning:'gặp rủi ro'},
  {phrase:'set a record', meaning:'lập kỷ lục'},
  {phrase:'set an example', meaning:'làm gương'},
  {phrase:'set a goal', meaning:'đặt mục tiêu'},
  {phrase:'set up a business', meaning:'thành lập doanh nghiệp'},
  {phrase:'put pressure on', meaning:'gây áp lực lên'},
  {phrase:'put forward', meaning:'đề xuất'},
  {phrase:'put an end to', meaning:'chấm dứt'},
  {phrase:'put emphasis on', meaning:'nhấn mạnh vào'},
  {phrase:'put off', meaning:'trì hoãn'},
  {phrase:'lose weight', meaning:'giảm cân'},
  {phrase:'lose touch with', meaning:'mất liên lạc với'},
  {phrase:'lose interest in', meaning:'mất hứng thú với'},
  {phrase:'lose your temper', meaning:'nổi nóng'},
  {phrase:'win a prize', meaning:'giành giải thưởng'},
  {phrase:'win a medal', meaning:'giành huy chương'},
  {phrase:'save money', meaning:'tiết kiệm tiền'},
  {phrase:'save time', meaning:'tiết kiệm thời gian'},
  {phrase:'save energy', meaning:'tiết kiệm năng lượng'},
  {phrase:'save the environment', meaning:'bảo vệ môi trường'},
  {phrase:'spend time on', meaning:'dành thời gian cho'},
  {phrase:'waste time', meaning:'lãng phí thời gian'},
  {phrase:'waste money', meaning:'lãng phí tiền bạc'},
  {phrase:'raise awareness', meaning:'nâng cao nhận thức'},
  {phrase:'raise money', meaning:'quyên tiền'},
  {phrase:'raise a question', meaning:'đặt câu hỏi'},
  {phrase:'raise funds', meaning:'gây quỹ'},
  {phrase:'reach a conclusion', meaning:'đi đến kết luận'},
  {phrase:'reach an agreement', meaning:'đạt được thoả thuận'},
  {phrase:'achieve a goal', meaning:'đạt được mục tiêu'},
  {phrase:'gain experience', meaning:'tích luỹ kinh nghiệm'},
  {phrase:'gain weight', meaning:'tăng cân'},
  {phrase:'gain access to', meaning:'được tiếp cận với'},
  {phrase:'face a challenge', meaning:'đối mặt với thách thức'},
  {phrase:'face a problem', meaning:'đối mặt với vấn đề'},
  {phrase:'meet a deadline', meaning:'đáp ứng thời hạn'},
  {phrase:'meet requirements', meaning:'đáp ứng yêu cầu'},
  {phrase:'meet a need', meaning:'đáp ứng nhu cầu'},
  {phrase:'ask for advice', meaning:'xin lời khuyên'},
  {phrase:'play a role in', meaning:'đóng vai trò trong'},
  {phrase:'play a part in', meaning:'đóng góp phần vào'},
  {phrase:'draw a conclusion', meaning:'rút ra kết luận'},
  {phrase:'draw attention to', meaning:'thu hút sự chú ý đến'},
  {phrase:'build a relationship', meaning:'xây dựng mối quan hệ'},
  {phrase:'carry out research', meaning:'tiến hành nghiên cứu'},
  {phrase:'carry out an experiment', meaning:'thực hiện thí nghiệm'},
  {phrase:'heavy rain', meaning:'mưa lớn'},
  {phrase:'heavy traffic', meaning:'giao thông đông đúc'},
  {phrase:'heavy smoker', meaning:'người hút thuốc nhiều'},
  {phrase:'heavy drinker', meaning:'người uống rượu nhiều'},
  {phrase:'strong wind', meaning:'gió mạnh'},
  {phrase:'strong evidence', meaning:'bằng chứng thuyết phục'},
  {phrase:'strong economy', meaning:'nền kinh tế mạnh'},
  {phrase:'high demand', meaning:'nhu cầu cao'},
  {phrase:'high quality', meaning:'chất lượng cao'},
  {phrase:'high expectations', meaning:'kỳ vọng cao'},
  {phrase:'high risk', meaning:'rủi ro cao'},
  {phrase:'deep sleep', meaning:'giấc ngủ sâu'},
  {phrase:'deep breath', meaning:'hít thở sâu'},
  {phrase:'deep concern', meaning:'mối lo ngại sâu sắc'},
  {phrase:'close relationship', meaning:'mối quan hệ thân thiết'},
  {phrase:'close attention', meaning:'sự chú ý sát sao'},
  {phrase:'fast food', meaning:'thức ăn nhanh'},
  {phrase:'hard work', meaning:'làm việc chăm chỉ'},
  {phrase:'hard evidence', meaning:'bằng chứng xác thực'},
  {phrase:'light rain', meaning:'mưa nhỏ'},
  {phrase:'light traffic', meaning:'giao thông thông thoáng'},
  {phrase:'bright future', meaning:'tương lai tươi sáng'},
  {phrase:'bright idea', meaning:'ý tưởng hay'},
  {phrase:'severe weather', meaning:'thời tiết khắc nghiệt'},
  {phrase:'severe shortage', meaning:'sự thiếu hụt nghiêm trọng'},
  {phrase:'severe damage', meaning:'thiệt hại nghiêm trọng'},
  {phrase:'fluent in', meaning:'thông thạo, trôi chảy'},
  {phrase:'keen interest', meaning:'sự quan tâm sâu sắc'},
  {phrase:'similar to', meaning:'tương tự với'},
  {phrase:'vivid imagination', meaning:'trí tưởng tượng sống động'},
  {phrase:'vivid memory', meaning:'ký ức sống động'},
  {phrase:'wide range', meaning:'phạm vi rộng'},
  {phrase:'widely available', meaning:'có sẵn rộng rãi'},
  {phrase:'renewable energy', meaning:'năng lượng tái tạo'},
  {phrase:'environmental protection', meaning:'bảo vệ môi trường'},
  {phrase:'environmentally friendly', meaning:'thân thiện với môi trường'},
  {phrase:'public transport', meaning:'giao thông công cộng'},
  {phrase:'public opinion', meaning:'dư luận'},
  {phrase:'global warming', meaning:'nóng lên toàn cầu'},
  {phrase:'global economy', meaning:'nền kinh tế toàn cầu'},
  {phrase:'economic growth', meaning:'tăng trưởng kinh tế'},
  {phrase:'economic development', meaning:'phát triển kinh tế'},
  {phrase:'social media', meaning:'mạng xã hội'},
  {phrase:'social skills', meaning:'kỹ năng xã hội'},
];
// Trả về các collocation có chứa "word" như 1 TỪ trọn vẹn (không phải chuỗi
// con) trong cụm — nhờ vậy gõ "make" gợi ý mọi cụm "make ...", mà gõ
// "decision" cũng gợi ý ngược lại "make a decision".
function collocationSuggestionsFor(word){
  const w = (word||'').trim().toLowerCase();
  if(!w) return [];
  return COLLOCATION_BANK.filter(c=>
    c.phrase.toLowerCase().split(/\s+/).some(tok=>tok.replace(/[^a-z']/g,'')===w)
  );
}

/* ---------------- state ---------------- */
let vocabSearch = '';
let editVocabId = null;      // sửa từ này nếu có id, thêm mới nếu null
let deleteVocabId = null;
let vocabReviewQueue = [];
let vocabReviewIdx = 0;
let vocabFlipped = false;
let vocabSessionGraded = new Map(); // từ đã chấm trong phiên này (id → từ), để xếp lại các từ sắp đến hạn học lại
let vocabLapseSession = new Set(); // các từ đã bị tính 1 lần "Quên" trong phiên này
let vocabQuickLimit = 0;           // >0: phiên "Ôn nhanh" chỉ gồm từng này từ
let vocabLeechSession = false;     // phiên hiện tại là bộ Từ cứng đầu
let vocabEnShownIdx = -1;       // vị trí thẻ (trong hàng đợi) đã bấm "Hiện nghĩa tiếng Anh" — chỉ ở chế độ lật thẻ
let vocabSessionXpEarned = 0;
let vocabSessionCompletionHandled = false;
let vocabTopicFilter = null;       // lọc danh sách theo chủ đề ở Trang chủ Từ vựng (null = Tất cả)
let addVocabTopicChoice = null;    // chủ đề đang chọn ở màn Thêm/Sửa từ vựng
let vocabTopicModalOpen = false;   // modal tạo/đổi tên chủ đề
let editVocabTopicId = null;       // đang đổi tên chủ đề này (null = đang tạo mới)
let newVocabTopicParentId = null;  // tạo chủ đề mới bên trong chủ đề này (null = chủ đề gốc)
let addVocabFamilyChoice = null;   // họ từ đang chọn ở màn Thêm/Sửa từ vựng
let vocabFamilyModalOpen = false;  // modal tạo/đổi tên/xoá họ từ
let editVocabFamilyId = null;      // đang đổi tên họ từ này (null = đang tạo mới)
let lastSpokenVocabIdx = -1;       // tránh đọc lại từ cũ mỗi lần render() lại màn ôn tập
let dictationVocabValue = '';      // đang gõ gì ở chế độ "Nghe – gõ chính tả", cho đúng từ hiện tại
let dictationVocabChecked = false; // đã bấm "Kiểm tra" cho từ hiện tại chưa
let dictationVocabCorrect = false;
let addVocabCollocations = [];     // các cụm từ đi kèm đang soạn ở màn Thêm/Sửa từ vựng: {id, phrase, meaning}
// Bản nháp các ô đang gõ ở màn Thêm/Sửa từ. render() luôn xoá sạch giao diện rồi
// dựng lại, mà các ô này trước đây chỉ lấy giá trị từ từ đang sửa (rỗng khi thêm
// mới) → bất kỳ lần vẽ lại nền nào (chuông thông báo tải mỗi 60 giây...) cũng làm
// MẤT hết chữ đang gõ. Giờ giá trị được đọc từ DOM vào bản nháp ngay trước mỗi
// lần render() và đổ lại vào ô sau khi dựng — kể cả giá trị do nút "tự động
// điền" gán bằng code.
let vocabAddDraft = null; // {key, word, pos, ipa, meaning, example}
const VOCAB_ADD_DRAFT_KEY = 'srs_vocab_add_draft';
function persistVocabAddDraft(){
  try{
    syncVocabAddDraft();
    const d = vocabAddDraft;
    if(VIEW==='vocab-add' && d && ((d.word||'').trim() || (d.meaning||'').trim() || (d.ipa||'').trim() || (d.example||'').trim())){
      localStorage.setItem(VOCAB_ADD_DRAFT_KEY, JSON.stringify({ draft: d, topic: addVocabTopicChoice||null, family: addVocabFamilyChoice||null, collocations: addVocabCollocations||[] }));
    }
  }catch(e){ /* bỏ qua */ }
}
function resetVocabAddDraft(){
  vocabAddDraft = null;
  try{ localStorage.removeItem(VOCAB_ADD_DRAFT_KEY); }catch(e){ /* bỏ qua */ }
}
// Gọi lúc khởi động app: nếu lần trước đang soạn dở 1 từ mà app bị tắt/khởi động
// lại (cập nhật phiên bản, hệ điều hành thu hồi bộ nhớ...) → mở lại đúng màn đó.
function restoreVocabAddDraft(){
  try{
    const raw = localStorage.getItem(VOCAB_ADD_DRAFT_KEY);
    if(!raw) return false;
    const saved = JSON.parse(raw);
    if(!saved || !saved.draft) return false;
    editVocabId = (saved.draft.key && vocabById(saved.draft.key)) ? saved.draft.key : null;
    vocabAddDraft = Object.assign({}, saved.draft, { key: editVocabId });
    addVocabTopicChoice = saved.topic || null;
    addVocabFamilyChoice = saved.family || null;
    addVocabCollocations = Array.isArray(saved.collocations) ? saved.collocations : [];
    vocabAddLoadedFor = editVocabId;
    VIEW = 'vocab-add';
    return true;
  }catch(e){ return false; }
}
window.addEventListener('pagehide', persistVocabAddDraft);
document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState==='hidden') persistVocabAddDraft(); });
function syncVocabAddDraft(){
  if(!vocabAddDraft) return;
  const ids = { word:'vocabWordInput', pos:'vocabPosInput', ipa:'vocabIpaInput', meaning:'vocabMeaningInput', meaningEn:'vocabMeaningEnInput', mnemonic:'vocabMnemonicInput', example:'vocabExampleInput' };
  for(const k in ids){
    const el = document.getElementById(ids[k]);
    if(el) vocabAddDraft[k] = el.value;
  }
}
let vocabAddLoadedFor = undefined; // id của từ mà addVocabCollocations đã nạp cho (undefined = chưa nạp lần nào, null = đang thêm từ mới)

// LUYỆN NÓI: dùng nhận diện giọng nói của trình duyệt (SpeechRecognition) để nghe
// bạn đọc to từ rồi so với từ cần đọc. Chạy tốt nhất trên Chrome (Android/máy
// tính); Safari/Firefox hỗ trợ kém hoặc không có; cần mạng + cho phép micro.
function speechRecognitionCtor(){ return window.SpeechRecognition || window.webkitSpeechRecognition || null; }
let _speakRec = null;
let vocabSpeakState = { idx:-1, status:'idle', heard:'', result:null, tries:0 };
function getSpeakState(){
  if(vocabSpeakState.idx !== vocabReviewIdx) vocabSpeakState = { idx:vocabReviewIdx, status:'idle', heard:'', result:null, tries:0 };
  return vocabSpeakState;
}
function levenshtein(a, b){
  const m = a.length, n = b.length;
  if(!m) return n; if(!n) return m;
  let prev = new Array(n+1), cur = new Array(n+1);
  for(let j=0;j<=n;j++) prev[j] = j;
  for(let i=1;i<=m;i++){
    cur[0] = i;
    for(let j=1;j<=n;j++){
      cur[j] = Math.min(prev[j]+1, cur[j-1]+1, prev[j-1] + (a[i-1]===b[j-1] ? 0 : 1));
    }
    [prev, cur] = [cur, prev];
  }
  return prev[n];
}
// Đúng hẳn → 'ok'; từ dài (>=6 chữ) mà nghe gần giống (>=80%) → 'close'; còn lại 'wrong'.
function judgeSpeech(alts, target){
  const t = normalizeRevAnswer(target);
  let best = 0, bestHeard = alts[0] || '';
  for(const a of alts){
    const h = normalizeRevAnswer(a);
    if(h === t) return { level:'ok', heard:a };
    const sim = (h && t) ? 1 - levenshtein(h, t) / Math.max(h.length, t.length) : 0;
    if(sim > best){ best = sim; bestHeard = a; }
  }
  return { level: (t.length >= 6 && best >= 0.8) ? 'close' : 'wrong', heard: bestHeard };
}
function listenForWord(w){
  const SR = speechRecognitionCtor();
  if(!SR){ toast('Trình duyệt này không hỗ trợ nhận diện giọng nói — nên dùng Chrome'); return; }
  const st = getSpeakState();
  const idx = vocabReviewIdx;
  try{ window.speechSynthesis && window.speechSynthesis.cancel(); }catch(e){ /* bỏ qua */ }
  try{ if(_ttsAudio) _ttsAudio.pause(); }catch(e){ /* bỏ qua */ }
  try{ if(_speakRec) _speakRec.abort(); }catch(e){ /* bỏ qua */ }
  const rec = new SR();
  _speakRec = rec;
  rec.lang = 'en-US';
  rec.interimResults = false;
  rec.maxAlternatives = 5;
  rec.continuous = false;
  let got = false;
  const stillHere = ()=> vocabSpeakState.idx === idx && VIEW === 'vocab-review';
  rec.onresult = (e)=>{
    got = true;
    const alts = [];
    for(let i=0; i<e.results.length; i++){ for(let j=0; j<e.results[i].length; j++) alts.push(e.results[i][j].transcript); }
    if(!stillHere()) return;
    const r = judgeSpeech(alts, w.word);
    st.status = 'idle'; st.heard = r.heard; st.tries += 1;
    if(r.level === 'wrong'){
      st.result = null; st.lastWrong = true;
    } else {
      st.result = r.level; st.lastWrong = false;
      vocabFlipped = true;
    }
    render();
  };
  rec.onerror = (e)=>{
    got = true;
    if(!stillHere()) return;
    st.status = 'idle';
    const msg = { 'not-allowed':'Hãy cho phép trang này dùng micro rồi thử lại', 'service-not-allowed':'Hãy cho phép trang này dùng micro rồi thử lại',
      'no-speech':'Không nghe thấy gì — thử nói to hơn', 'audio-capture':'Không tìm thấy micro', 'network':'Cần có mạng để nhận diện giọng nói',
      'aborted':'' }[e.error];
    if(msg !== '') toast(msg || 'Không nhận diện được giọng nói');
    render();
  };
  rec.onend = ()=>{
    if(!got && stillHere() && st.status === 'listening'){ st.status = 'idle'; toast('Không nghe thấy gì — thử lại nhé'); render(); }
  };
  try{
    st.status = 'listening'; st.lastWrong = false;
    rec.start();
    render();
  }catch(e){
    st.status = 'idle';
    toast('Không bật được micro');
    render();
  }
}

// ÔN CHIỀU NGƯỢC (nghĩa → từ tiếng Anh): thẻ hiện nghĩa tiếng Việt, bạn gõ lại
// từ tiếng Anh. Chỉ áp dụng cho từ ĐÃ ôn thuộc (đã nhớ liên tiếp REVERSE_MIN_REPS
// lần) và không phải từ cứng đầu. Chấm điểm dùng chung lịch ôn của từ — quên ở
// chiều ngược thì từ quay lại học chiều thuận như bình thường.
const REVERSE_MIN_REPS = 3;
let vocabRevByIdx = {};   // vị trí thẻ trong hàng đợi → true nếu thẻ đó ôn chiều ngược
let vocabRevState = { idx:-1, typed:'', result:null, hint:false };
function getRevState(){
  if(vocabRevState.idx !== vocabReviewIdx) vocabRevState = { idx:vocabReviewIdx, typed:'', result:null, hint:false, startedAt:Date.now() };
  return vocabRevState;
}
function isReverseCard(w){
  const seen = w.lastReview !== undefined || (w.reps||0) > 0;
  if(!seen) return false;
  if(vocabReviewInputMode === 'strict') return true;   // nghiêm khắc: từ nào đã học cũng phải gõ lại
  if(w.leech) return false;
  if(vocabReviewInputMode === 'reverse') return true;
  if(vocabReviewInputMode !== 'flip') return false;
  const cached = vocabRevByIdx[vocabReviewIdx];
  if(cached !== undefined) return cached;
  const mode = (DATA.settings && DATA.settings.vocabReverseMode) || 'sometimes';
  const p = mode === 'off' ? 0 : (mode === 'often' ? 0.7 : 0.35);
  const r = (w.reps||0) >= REVERSE_MIN_REPS && Math.random() < p;
  vocabRevByIdx[vocabReviewIdx] = r;
  return r;
}
function normalizeRevAnswer(t){
  return String(t||'').toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}'\- ]+/gu, ' ').replace(/\s+/g, ' ').trim();
}
function revHintPattern(word){
  return String(word).split('').map((ch,i)=> /[\p{L}\p{N}]/u.test(ch) ? (i===0 ? ch : '_') : (ch===' ' ? ' ' : ch)).join(' ');
}
function maskWordInText(text, word){
  if(!text) return '';
  const base = String(word).trim();
  if(!base) return text;
  const stem = base.length > 5 ? base.slice(0, -2) : base;
  const esc = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try{ return text.replace(new RegExp('\\b' + esc + '[\\p{L}]*', 'giu'), '_____'); }
  catch(e){ return text; }
}

// -- Chế độ ôn tập từ vựng: 'flip' (lật thẻ) | 'quiz' (trắc nghiệm) | 'dictation' | 'reverse' (nghĩa → từ)
// -- giống hệt kiểu chọn chế độ ở màn ôn thẻ thường, nhưng tách state riêng
// vì đây là 2 hàng đợi ôn tập độc lập nhau.
let vocabReviewInputMode = 'flip';
try{ vocabReviewInputMode = localStorage.getItem('srs_vocab_review_mode') || 'flip'; }catch(e){ /* ignore */ }
function setVocabReviewInputMode(mode){
  vocabReviewInputMode = mode;
  try{ localStorage.setItem('srs_vocab_review_mode', mode); }catch(e){ /* ignore */ }
}
let vocabReviewMenuOpen = false;
let quizVocabCurrentWordId = null;   // từ hiện tại mà quizVocabCurrentChoices đã sinh cho
let quizVocabCurrentChoices = [];    // 4 phương án nghĩa (đã xáo trộn)
let quizVocabSelectedChoice = null;
let quizVocabIsCorrect = false;

// Xoá sạch trạng thái "đang chọn trắc nghiệm" — gọi mỗi khi chuyển sang từ
// khác, y hệt resetAnswerInputState() bên ôn thẻ thường.
function resetVocabAnswerInputState(){
  quizVocabCurrentWordId = null;
  quizVocabCurrentChoices = [];
  quizVocabSelectedChoice = null;
  quizVocabIsCorrect = false;
  dictationVocabValue = '';
  dictationVocabChecked = false;
  dictationVocabCorrect = false;
}

// Chấm chế độ "Nghe – gõ chính tả": so khớp chữ gõ vào với đúng CHÍNH TẢ
// của từ (w.word), không phải nghĩa — khác với checkTypedAnswer() ở thẻ
// thường. Dùng chung normalizeForCompare() nên không phân biệt hoa/thường
// và bỏ qua khoảng trắng thừa 2 đầu.
function checkVocabDictation(){
  const w = vocabReviewQueue[vocabReviewIdx];
  const input = document.getElementById('vocabDictationInput');
  dictationVocabValue = input ? input.value : '';
  dictationVocabCorrect = !!dictationVocabValue.trim() && normalizeForCompare(dictationVocabValue) === normalizeForCompare(w.word);
  dictationVocabChecked = true;
  vocabFlipped = true;
  render();
}

// Sinh 3 phương án nghĩa nhiễu cho 1 từ — ưu tiên lấy nghĩa của các từ khác
// CÙNG chủ đề trước (nhiễu hợp lý về mặt ngữ nghĩa), thiếu thì lấy thêm từ
// toàn bộ kho từ vựng. Giống hệt cách buildQuizChoices() làm với thẻ.
function buildVocabQuizChoices(word){
  const correct = word.meaning;
  const correctKey = normalizeForCompare(correct);
  const seen = new Set([correctKey]);
  const distractors = [];
  // Bốc ngẫu nhiên từng từ rồi kiểm tra tại chỗ (chỉ chuẩn hoá chuỗi cho các
  // từ được bốc) — không lọc/sắp xếp cả kho mỗi lần ra câu hỏi, nên 10.000 từ
  // vẫn ra đáp án tức thì.
  const draw = (pool, tries)=>{
    if(!pool.length) return;
    for(let t=0; t<tries && distractors.length<3; t++){
      const w = pool[Math.floor(Math.random()*pool.length)];
      if(!w || w.id===word.id) continue;
      const m = (w.meaning||'').trim();
      if(!m) continue;
      const key = normalizeForCompare(m);
      if(seen.has(key)) continue;
      seen.add(key); distractors.push(m);
    }
  };
  if(word.topicId){
    draw(DATA.vocab.filter(w=>w.topicId===word.topicId), 40);
  }
  if(distractors.length < 3) draw(DATA.vocab, 120);
  const choices = [correct, ...distractors];
  for(let i=choices.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [choices[i],choices[j]]=[choices[j],choices[i]]; }
  return choices;
}

function selectVocabQuizChoice(choice){
  const w = vocabReviewQueue[vocabReviewIdx];
  quizVocabSelectedChoice = choice;
  quizVocabIsCorrect = normalizeForCompare(choice) === normalizeForCompare(w.meaning);
  vocabFlipped = true;
  render();
}

const POS_QUICK_PICKS = ['n.','v.','adj.','adv.'];

/* ---------------- Trò chơi: Tìm từ trọng âm khác ---------------- */
// Từ chuỗi phiên âm IPA đã lưu sẵn cho mỗi từ (w.ipa), suy ra: từ có mấy
// âm tiết và âm tiết thứ mấy được nhấn (trọng âm chính, dấu ˈ) — dùng để
// tự sinh câu hỏi "tìm từ có trọng âm khác 3 từ còn lại" (đúng dạng bài
// hay gặp trong đề thi THPT) mà không cần nhập tay thêm dữ liệu gì.
//
// Cách làm: gộp các ký tự nguyên âm IPA liên tiếp thành 1 "âm tiết" (nguyên
// âm đôi như eɪ/aʊ/ɔɪ viết bằng 2 ký tự nguyên âm liền nhau vẫn tính là 1
// âm tiết, không tăng thêm) — không cố tách chính xác ranh giới phụ âm vì
// không cần thiết cho mục đích so trọng âm. Âm tiết nào có dấu ˈ đứng ngay
// trước nó (tính từ sau âm tiết trước đó) thì là âm tiết được nhấn.
const IPA_VOWEL_RE = /[iyɪʏeɛœøɐaɶɑɒɔʌɤoʊuɯəɚɜɝæ]/;
function parseIpaStress(raw){
  if(!raw) return null;
  let s = raw.split(',')[0]; // nhiều cách phát âm cách nhau bởi dấu phẩy → chỉ lấy cách đầu
  s = s.trim().replace(/^[\/\[]/, '').replace(/[\/\]]$/, '').trim();
  if(!s) return null;

  let syllables = 0;
  let stressIndex = null;
  let stressPending = false; // vừa gặp dấu ˈ, chưa gán được cho âm tiết nào
  let inVowelRun = false;

  for(const ch of s){
    if(ch === 'ˈ' || ch === "'"){ stressPending = true; continue; }
    if(ch === 'ˌ'){ continue; } // trọng âm phụ — bỏ qua, chỉ quan tâm trọng âm chính
    if(IPA_VOWEL_RE.test(ch)){
      if(!inVowelRun){
        inVowelRun = true;
        syllables += 1;
        if(stressPending){ stressIndex = syllables; stressPending = false; }
      }
    } else if(ch === 'ː'){
      // dấu kéo dài nguyên âm — vẫn thuộc âm tiết đang mở, không đổi gì
    } else {
      inVowelRun = false;
    }
  }

  if(syllables < 2 || stressIndex === null) return null; // đơn âm tiết hoặc thiếu dấu trọng âm — không dùng được cho trò này
  return { syllables, stressIndex };
}

function wordStressInfo(w){
  if(!w || !w.ipa) return null;
  return parseIpaStress(w.ipa);
}

let stressGameQuestions = [];
let stressGameIdx = 0;
let stressGameSelected = null;
let stressGameChecked = false;
let stressGameCorrectCount = 0;
const STRESS_GAME_QUESTION_COUNT = 10; // số câu tối đa mỗi lượt chơi

// Dựng bộ câu hỏi cho 1 lượt chơi: mỗi câu gồm 4 từ CÙNG số âm tiết, trong
// đó 3 từ trọng âm rơi vào cùng 1 vị trí, 1 từ rơi vào vị trí khác. Lấy
// thẳng từ kho Từ vựng Anh (DATA.vocab) đã có, không phụ thuộc từ nào đang
// đến hạn ôn hay chưa — vì đây là bài luyện thêm, không phải ôn theo SRS.
function buildStressGameQuestions(){
  const infos = DATA.vocab
    .map(w=>({ w, info: wordStressInfo(w) }))
    .filter(x=>x.info);

  // Gộp theo số âm tiết, rồi trong mỗi nhóm gộp tiếp theo vị trí trọng âm.
  const bySyll = new Map();
  infos.forEach(({w, info})=>{
    if(!bySyll.has(info.syllables)) bySyll.set(info.syllables, new Map());
    const byStress = bySyll.get(info.syllables);
    if(!byStress.has(info.stressIndex)) byStress.set(info.stressIndex, []);
    byStress.get(info.stressIndex).push(w);
  });

  // Chỉ giữ nhóm (theo số âm tiết) có ≥2 kiểu trọng âm khác nhau, và có ít
  // nhất 1 kiểu đủ ≥3 từ để làm 3 phương án "giống nhau".
  const validGroups = [];
  bySyll.forEach((byStress)=>{
    const patterns = Array.from(byStress.entries());
    if(patterns.length < 2) return;
    if(!patterns.some(([,list])=>list.length>=3)) return;
    validGroups.push(patterns);
  });
  if(validGroups.length===0) return [];

  function pickN(arr, n){
    const copy = arr.slice();
    for(let i=copy.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [copy[i],copy[j]]=[copy[j],copy[i]]; }
    return copy.slice(0, n);
  }

  const questions = [];
  const maxAttempts = STRESS_GAME_QUESTION_COUNT * 6; // đề phòng nhóm nào cũng lỡ không đủ, tránh vòng lặp vô hạn
  let attempts = 0;
  while(questions.length < STRESS_GAME_QUESTION_COUNT && attempts < maxAttempts){
    attempts += 1;
    const patterns = validGroups[Math.floor(Math.random()*validGroups.length)];
    const majorPatterns = patterns.filter(([,list])=>list.length>=3);
    const majorEntry = majorPatterns[Math.floor(Math.random()*majorPatterns.length)];
    const otherPatterns = patterns.filter(([stressIdx])=>stressIdx!==majorEntry[0]);
    if(otherPatterns.length===0) continue;
    const oddEntry = otherPatterns[Math.floor(Math.random()*otherPatterns.length)];

    const sameWords = pickN(majorEntry[1], 3);
    if(sameWords.length < 3) continue;
    const oddWord = oddEntry[1][Math.floor(Math.random()*oddEntry[1].length)];

    const options = [
      ...sameWords.map(w=>({ id:w.id, word:w.word, ipa:w.ipa, odd:false })),
      { id: oddWord.id, word: oddWord.word, ipa: oddWord.ipa, odd:true },
    ];
    for(let i=options.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [options[i],options[j]]=[options[j],options[i]]; }
    questions.push({ options, oddIndex: options.findIndex(o=>o.odd) });
  }
  return questions;
}

function startStressGame(){
  stressGameQuestions = buildStressGameQuestions();
  stressGameIdx = 0;
  stressGameSelected = null;
  stressGameChecked = false;
  stressGameCorrectCount = 0;
  setView('vocab-stress');
}

// Cộng XP nhẹ mỗi câu trả lời đúng — không đụng tới grade()/lịch ôn SRS của
// từ (trò này kiểm tra kiến thức trọng âm, không phải test khả năng nhớ
// nghĩa nên không nên ảnh hưởng lịch ôn từ đó).
function recordStressGameXp(correct){
  if(!correct) return;
  normalizeProgress();
  const p = DATA.progress;
  const beforeLevel = computeLevel(p.xp).level;
  p.xp += 1;
  recordStudyDay();
  evaluateThresholdBadges();
  const afterLevel = computeLevel(p.xp).level;
  if(afterLevel > beforeLevel) toast(`🎉 Lên cấp ${afterLevel}!`);
  saveData();
}

function renderVocabStressGame(){
  const wrap = document.createElement('div');
  wrap.className = 'review-wrap';

  if(stressGameQuestions.length===0){
    wrap.innerHTML = `<div class="review-done">
      <div class="glyph">🎯</div>
      <h2 class="display">Chưa đủ dữ liệu</h2>
      <p>Cần ít nhất 4 từ có phiên âm (IPA) cùng số âm tiết, trong đó có từ trọng âm khác nhau, mới ra được câu hỏi. Hãy thêm hoặc điền phiên âm cho nhiều từ hơn rồi quay lại nhé.</p>
    </div>`;
    const btn = document.createElement('button');
    btn.className = 'hero-btn'; btn.style.maxWidth = '260px'; btn.textContent = 'Về Từ vựng Anh';
    btn.onclick = ()=> setView('vocab');
    wrap.querySelector('.review-done').appendChild(btn);
    return wrap;
  }

  if(stressGameIdx >= stressGameQuestions.length){
    wrap.innerHTML = `<div class="review-done">
      <div class="glyph">🎉</div>
      <h2 class="display">Xong rồi!</h2>
      <p>Bạn đã trả lời đúng ${stressGameCorrectCount}/${stressGameQuestions.length} câu.</p>
    </div>`;
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex; flex-direction:column; gap:10px; max-width:260px; margin:18px auto 0;';
    const again = document.createElement('button');
    again.className = 'hero-btn'; again.textContent = 'Chơi lượt mới';
    again.onclick = ()=> startStressGame();
    const back = document.createElement('button');
    back.className = 'hero-btn'; back.style.cssText = 'background:var(--bg-elev); color:var(--ink);'; back.textContent = 'Về Từ vựng Anh';
    back.onclick = ()=> setView('vocab');
    actions.appendChild(again); actions.appendChild(back);
    wrap.querySelector('.review-done').appendChild(actions);
    return wrap;
  }

  const q = stressGameQuestions[stressGameIdx];

  const topbar = document.createElement('div');
  topbar.className = 'review-topbar';
  topbar.innerHTML = `
    <button class="review-icon-btn review-back" aria-label="Đóng">←</button>
    <div class="review-counters"><span class="rc rc-blue active">${stressGameIdx+1}/${stressGameQuestions.length}</span></div>
    <div style="display:flex;"></div>
  `;
  topbar.querySelector('.review-back').onclick = ()=> setView('vocab');
  wrap.appendChild(topbar);

  const prompt = document.createElement('p');
  prompt.style.cssText = 'text-align:center; color:var(--ink-faint); font-size:13px; margin:4px 16px 14px;';
  prompt.textContent = 'Chọn từ có trọng âm khác 3 từ còn lại:';
  wrap.appendChild(prompt);

  const choicesEl = document.createElement('div');
  choicesEl.className = 'quiz-choices' + (stressGameChecked ? ' answered' : '');
  q.options.forEach((opt, i)=>{
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'quiz-choice';
    const ipaClean = opt.ipa ? opt.ipa.replace(/^[\/\[]|[\/\]]$/g, '') : '';
    if(stressGameChecked){
      btn.disabled = true;
      const isOdd = i===q.oddIndex;
      const isChosen = i===stressGameSelected;
      btn.className += isOdd ? ' correct' : (isChosen ? ' wrong' : '');
      btn.innerHTML = `<span style="font-weight:600;">${escapeHtml(opt.word)}</span>` +
        (ipaClean ? ` <span style="opacity:0.75; font-size:0.85em;">/${escapeHtml(ipaClean)}/</span>` : '') +
        (isOdd ? ' ✓' : (isChosen ? ' ✗' : ''));
    } else {
      btn.innerHTML = `<span style="display:inline-flex; align-items:center; gap:6px; justify-content:center; width:100%;">
        <span>${escapeHtml(opt.word)}</span>
        <span class="stress-speak-btn" role="button" aria-label="Nghe" style="font-size:0.85em;">🔊</span>
      </span>`;
      btn.querySelector('.stress-speak-btn').onclick = (e)=>{ e.stopPropagation(); speakWord(opt.word); };
      btn.onclick = ()=>{
        stressGameSelected = i;
        stressGameChecked = true;
        const correct = i===q.oddIndex;
        if(correct) stressGameCorrectCount += 1;
        recordStressGameXp(correct);
        render();
      };
    }
    choicesEl.appendChild(btn);
  });
  wrap.appendChild(choicesEl);

  if(stressGameChecked){
    const correct = stressGameSelected===q.oddIndex;
    const feedback = document.createElement('div');
    feedback.className = 'type-feedback ' + (correct ? 'correct' : 'wrong');
    feedback.textContent = correct ? '✓ Chính xác!' : '✗ Chưa đúng rồi.';
    wrap.insertBefore(feedback, choicesEl);

    const nextBtn = document.createElement('button');
    nextBtn.className = 'reveal-btn';
    nextBtn.textContent = stressGameIdx+1 < stressGameQuestions.length ? 'Câu tiếp theo →' : 'Xem kết quả';
    nextBtn.onclick = ()=>{
      stressGameIdx += 1;
      stressGameSelected = null;
      stressGameChecked = false;
      render();
    };
    wrap.appendChild(nextBtn);
  }

  return wrap;
}

/* ---------------- màn Từ vựng Anh (danh sách) ---------------- */
function renderVocabHome(){
  const wrap = document.createElement('div');
  wrap.style.display = 'contents';

  const header = document.createElement('header');
  header.className = 'topbar';
  header.innerHTML = `<h1 class="display">Từ vựng Anh</h1>`;
  const headerActions = document.createElement('div');
  headerActions.style.cssText = 'display:flex; align-items:center; gap:12px;';
  if(AUTH.token) headerActions.appendChild(renderBellButton());
  const gearBtn = document.createElement('button');
  gearBtn.className = 'gear-btn'; gearBtn.setAttribute('aria-label','Cài đặt'); gearBtn.setAttribute('title','Cài đặt');
  gearBtn.textContent = '⚙';
  gearBtn.onclick = ()=>{ settingsPanelOpen = true; settingsPanelFresh = true; render(); };
  headerActions.appendChild(gearBtn);
  header.appendChild(headerActions);
  wrap.appendChild(header);

  const main = document.createElement('main');
  _vocabTopicCounts = computeVocabTopicCounts();
  const vst = vocabStats();
  const due = vst.review.length + vst.newWords.length;

  const hero = document.createElement('div');
  hero.className = 'hero-card';
  hero.innerHTML = `
    <div class="hero-number">${due}</div>
    <div class="hero-label">từ đến hạn ôn hôm nay</div>
    <div style="font-size:12.5px; color:var(--ink-faint); margin:4px 0 10px;">${vst.learningCount} đang học lại (bậc phút) · ${vst.reviewCount} ôn lại · ${vst.newWords.length} từ mới${vst.newTotal>vst.newWords.length ? ` · còn ${vst.newTotal-vst.newWords.length} từ chưa học (mở dần các ngày sau)` : ''}${vst.hidden>0 ? ' · còn ' + vst.hidden + ' từ quá hạn xếp sang ngày sau' : ''}</div>
    <div style="font-size:12px; color:var(--ink-faint); margin:-6px 0 10px;">Đến hạn cả ngày hôm nay: ${vst.todayTotal} từ · đã ôn hôm nay: ${vst.reviewedToday}${vst.cap>0 ? '/' + vst.cap : ''}</div>
    <button class="hero-btn" ${due===0?'disabled':''}>${due===0 ? 'Đã ôn hết — quay lại sau' : (due>vocabBatchSize() ? 'Học lượt ' + vocabBatchSize() + ' từ →' : 'Bắt đầu ôn tập →')}</button>
  `;
  hero.querySelector('button').onclick = ()=>{ if(due>0) startVocabReview(); };
  // 2 lối tắt vào thẳng đúng chế độ ôn muốn dùng, khỏi phải mở màn ôn tập
  // rồi vào menu ⋮ đổi chế độ mới bắt đầu được.
  const modeRow = document.createElement('div');
  modeRow.style.cssText = 'display:flex; flex-wrap:wrap; gap:8px; justify-content:center; margin-top:12px;' + (due===0 ? ' opacity:0.45; pointer-events:none;' : '');
  modeRow.innerHTML = `
    <button type="button" class="chip" data-mode="flip">🔄 Lật thẻ</button>
    <button type="button" class="chip" data-mode="quiz">🧠 Trắc nghiệm nhanh</button>
    <button type="button" class="chip" data-mode="dictation">🎧 Nghe – gõ chính tả</button>
    <button type="button" class="chip" data-mode="speak">🎤 Luyện nói</button>
    <button type="button" class="chip" data-mode="strict">🔒 Nghiêm khắc</button>
    <button type="button" class="chip" data-battle="boss">⚔️ Đấu trùm</button>
    <button type="button" class="chip" data-quick="5">⚡ Ôn nhanh 5 từ</button>
  `;
  modeRow.querySelectorAll('[data-mode]').forEach(btn=>{
    btn.onclick = ()=>{
      if(due===0) return;
      if(btn.dataset.mode==='speak' && !speechRecognitionCtor()){ toast('Trình duyệt này không hỗ trợ nhận diện giọng nói — nên dùng Chrome'); return; }
      setVocabReviewInputMode(btn.dataset.mode);
      startVocabReview();
    };
  });
  modeRow.querySelector('[data-quick]').onclick = ()=>{ if(due===0) return; startVocabReview({ limit: 5 }); };
  modeRow.querySelector('[data-battle]').onclick = ()=>{ if(due===0) return; startVocabReview({ battle:'boss' }); };
  hero.appendChild(modeRow);
  {
    const pr = DATA.progress || {};
    if((pr.bossWins||0) > 0 || (pr.monstersSlain||0) > 0){
      const tl = document.createElement('div');
      tl.style.cssText = 'margin-top:10px; font-size:12.5px; color:var(--ink-faint); text-align:center;';
      tl.textContent = '🏆 Trùm đã hạ: ' + (pr.bossWins||0) + '  ·  ☠️ Quái vật cứng đầu đã diệt: ' + (pr.monstersSlain||0);
      hero.appendChild(tl);
    }
  }
  main.appendChild(hero);

  if(vst.hidden >= 20 || (vst.cap === 0 && vst.todayTotal >= 300)){
    const bc = document.createElement('div');
    bc.style.cssText = 'margin:0 16px 14px; padding:14px 16px; background:var(--bg-elev); border:2px solid var(--coral); border-radius:14px;';
    bc.innerHTML = `
      <div style="font-weight:600;">⚠️ Nợ ôn tập lớn: ${vst.todayTotal} từ đến hạn hôm nay</div>
      <div style="font-size:12.5px; color:var(--ink-faint); margin:4px 0 10px;">${vst.cap>0 ? 'Hôm nay app chỉ giao ' + vst.cap + ' từ (mức bạn đặt), ưu tiên từ dễ quên nhất.' : 'Quá nhiều để ôn trong một ngày.'} Chia nhỏ phần còn lại ra các ngày tới để biết khi nào hết nợ.</div>
      <button class="chip" type="button">📅 Chia nhỏ nợ ôn tập →</button>
    `;
    bc.querySelector('button').onclick = ()=>{ backlogPerDay = vst.cap > 0 ? vst.cap : 100; setView('vocab-backlog'); };
    main.appendChild(bc);
  }

  const goalN = vocabGoal();
  if(goalN > 0){
    const doneN = vocabReviewedToday();
    const reached = doneN >= goalN;
    // Đạt mục tiêu bằng cách khác (vd hạ mục tiêu xuống) mà chưa được đánh dấu → đánh dấu để chuỗi không bị đứt.
    if(reached && markVocabGoalHit()) saveDataSoon();
    const streak = vocabGoalStreak();
    const gc = document.createElement('div');
    gc.style.cssText = 'margin:0 16px 14px; padding:14px 16px; background:var(--bg-elev); border:1px solid var(--line); border-radius:14px;';
    gc.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:baseline; margin-bottom:8px;">
        <span style="font-weight:600;">🎯 Mục tiêu hôm nay</span>
        <span style="font-size:13.5px; color:${reached ? 'var(--teal)' : 'var(--ink-faint)'};"><b>${doneN}</b>/${goalN} từ</span>
      </div>
      <div style="height:10px; border-radius:6px; background:var(--line); overflow:hidden;">
        <div style="height:100%; width:${Math.min(100, Math.round(doneN/goalN*100))}%; background:var(--teal);"></div>
      </div>
      <div style="font-size:12.5px; color:var(--ink-faint); margin-top:8px;">${reached ? '🎉 Đã đạt mục tiêu hôm nay! Ôn thêm cũng rất tốt.' : 'Còn ' + (goalN-doneN) + ' từ nữa là đạt mục tiêu.'}${streak>0 ? ` · 🔥 Chuỗi đạt mục tiêu: <b>${streak}</b> ngày` : ''}</div>
    `;
    main.appendChild(gc);
  }

  const leechWords = DATA.vocab.filter(x=>x.leech);
  if(leechWords.length>0){
    const lc = document.createElement('div');
    lc.style.cssText = 'margin:0 16px 14px; padding:14px 16px; background:var(--bg-elev); border:1px solid var(--line); border-radius:14px;';
    lc.innerHTML = `
      <div style="font-weight:600;">🩹 Quái vật cứng đầu: ${leechWords.length} từ</div>
      <div style="font-size:12.5px; color:var(--ink-faint); margin:4px 0 10px;">Những từ bạn hay quên: học riêng, ghi mẹo nhớ, ôn dày hơn (tối đa ${LEECH_MAX_INTERVAL} ngày/lần) cho tới khi nhớ liên tiếp ${LEECH_RECOVER_STREAK} lần.</div>
      <button class="chip" type="button">⚔️ Săn quái vật cứng đầu →</button>
    `;
    lc.querySelector('button').onclick = ()=> startVocabReview({ leechOnly:true });
    main.appendChild(lc);
  }

  const pathEntry = document.createElement('button');
  pathEntry.type = 'button';
  pathEntry.className = 'chip';
  pathEntry.style.cssText = 'margin:0 16px 14px;';
  pathEntry.textContent = '🗺️ Lộ trình học theo chủ đề →';
  pathEntry.onclick = ()=>{ pathOpenUnit = null; setView('vocab-path'); };
  main.appendChild(pathEntry);

  const statsEntry = document.createElement('button');
  statsEntry.type = 'button';
  statsEntry.className = 'chip';
  statsEntry.style.cssText = 'margin:0 16px 14px;';
  statsEntry.textContent = '📊 Thống kê mức độ thuộc →';
  statsEntry.onclick = ()=> setView('vocab-stats');
  main.appendChild(statsEntry);

  const textEntry = document.createElement('button');
  textEntry.type = 'button';
  textEntry.className = 'chip';
  textEntry.style.cssText = 'margin:0 16px 14px;';
  textEntry.textContent = '📄 Quét từ trong đoạn văn →';
  textEntry.onclick = ()=> setView('vocab-text');
  main.appendChild(textEntry);

  // Trò "Tìm từ trọng âm khác" không phụ thuộc từ nào đến hạn ôn (dùng cả
  // kho từ vựng, không riêng từ due) nên đặt thành 1 lối vào riêng, luôn
  // bấm được kể cả khi hero phía trên đang khoá do due===0.
  const stressEntry = document.createElement('div');
  stressEntry.style.cssText = 'margin-top:12px;';
  const stressBtn = document.createElement('button');
  stressBtn.type = 'button';
  stressBtn.className = 'chip';
  stressBtn.style.cssText = 'width:100%; text-align:center; justify-content:center; padding:12px; font-size:14px;';
  stressBtn.textContent = '🎯 Tìm từ trọng âm khác';
  stressBtn.onclick = ()=> startStressGame();
  stressEntry.appendChild(stressBtn);
  main.appendChild(stressEntry);

  // Dự báo số từ đến hạn ôn mỗi ngày (giống phần Dự báo ôn tập của thẻ thường).
  // Đang lọc theo chủ đề thì chỉ tính các từ thuộc chủ đề đó (kể cả chủ đề con).
  if(DATA.vocab.length > 0){
    const forecastLabel = document.createElement('div');
    forecastLabel.className = 'section-label';
    forecastLabel.textContent = 'Dự báo ôn tập từ vựng';
    main.appendChild(forecastLabel);
    let forecastItems = DATA.vocab;
    if(vocabTopicFilter && vocabTopicById(vocabTopicFilter)){
      const ids = new Set(vocabTopicSubtreeIds(vocabTopicFilter));
      forecastItems = DATA.vocab.filter(w => w.topicId && ids.has(w.topicId));
    }
    main.appendChild(renderForecastChart(null, forecastItems, 'từ'));
  }

  const label = document.createElement('div');
  label.className = 'section-label';
  label.textContent = `Từ vựng đã lưu (${DATA.vocab.length})`;
  main.appendChild(label);

  const search = document.createElement('input');
  search.className = 'search-box';
  search.placeholder = 'Tìm từ hoặc nghĩa...';
  search.value = vocabSearch;
  let _searchTimer = null;
  search.oninput = (e)=>{ vocabSearch = e.target.value; clearTimeout(_searchTimer); _searchTimer = setTimeout(()=>renderVocabList(list), 200); };
  main.appendChild(search);

  // Không còn chủ đề đang lọc (vừa bị xoá ở nơi khác) → quay về "Tất cả".
  if(vocabTopicFilter && !vocabTopicById(vocabTopicFilter)) vocabTopicFilter = null;

  if(DATA.vocabTopics.length > 0){
    const topicSection = document.createElement('div');
    topicSection.style.cssText = 'margin-bottom:6px;';

    // "Tất cả" vẫn là 1 chip đơn, bấm 1 phát bỏ mọi bộ lọc chủ đề.
    const allRow = document.createElement('button');
    allRow.type = 'button';
    allRow.className = 'chip' + (vocabTopicFilter===null ? ' active' : '');
    allRow.style.cssText = 'margin-bottom:8px;';
    allRow.textContent = 'Tất cả';
    allRow.onclick = ()=>{ vocabTopicFilter = null; renderVocabHomeRefresh(); };
    topicSection.appendChild(allRow);

    // Cây chủ đề: chỉ hiện chủ đề gốc trước, chủ đề con nào cũng phải bấm
    // mũi tên ▶ của chủ đề mẹ mới lộ ra — nên dù 1 chủ đề mẹ có 100 chủ đề
    // con thì màn hình cũng không bị rối, chỉ dài ra khi thực sự mở xem.
    const treeWrap = document.createElement('div');
    renderVocabTopicTree(treeWrap, null, 0);
    topicSection.appendChild(treeWrap);

    const newBtn = document.createElement('button');
    newBtn.type = 'button';
    newBtn.className = 'chip chip-new';
    newBtn.style.cssText = 'margin-top:8px;';
    newBtn.textContent = '+ Chủ đề mới';
    newBtn.onclick = ()=>{ editVocabTopicId = null; newVocabTopicParentId = null; vocabTopicModalOpen = true; render(); };
    topicSection.appendChild(newBtn);

    main.appendChild(topicSection);
  }

  const list = document.createElement('div');
  main.appendChild(list);
  renderVocabList(list);

  wrap.appendChild(main);
  return wrap;
}

// Bấm chip "Tất cả"/chủ đề đổi cả bộ lọc lẫn hàng chip đang active → vẽ lại
// nguyên màn hình (đơn giản hơn vá từng phần), giữ nguyên chữ đang tìm.
function renderVocabHomeRefresh(){ render(); }

// Vẽ cây chủ đề (chủ đề mẹ → chủ đề con) dạng thu gọn/mở rộng theo chiều
// dọc — giống hệt cách vẽ cây Bộ thẻ (renderSubjectTree) — thay cho cách
// dồn hết vào 1 hàng chip cuộn ngang trước đây. Mỗi chủ đề có con sẽ có
// mũi tên ▶ để mở/thu; bấm vào TÊN chủ đề là chọn lọc theo chủ đề đó (và
// tiện thể mở luôn chủ đề con bên trong nếu có, đỡ phải bấm 2 lần).
function renderVocabTopicTree(main, parentId, depth){
  const children = childVocabTopics(parentId).slice().sort((a,b)=>a.name.localeCompare(b.name, 'vi'));
  children.forEach(t=>{
    const kids = childVocabTopics(t.id).length;
    const isOpen = expandedVocabTopics.has(t.id);
    const isSelected = vocabTopicFilter === t.id;
    const wordCount = (_vocabTopicCounts || (_vocabTopicCounts = computeVocabTopicCounts())).get(t.id) || 0;

    const row = document.createElement('div');
    row.className = 'subject-row' + (isSelected ? ' topic-selected' : '');
    row.style.paddingLeft = (6 + depth*20) + 'px';

    const expandBtn = document.createElement('button');
    expandBtn.type = 'button';
    if(kids>0){
      expandBtn.className = 'subject-expand' + (isOpen ? ' open' : '');
      expandBtn.textContent = '▶';
      expandBtn.setAttribute('aria-label', isOpen ? 'Thu gọn chủ đề con' : 'Mở chủ đề con');
      expandBtn.onclick = (e)=>{
        e.stopPropagation();
        toggleVocabTopicExpanded(t.id);
        render();
      };
    } else {
      expandBtn.className = 'subject-expand-spacer';
      expandBtn.tabIndex = -1;
      expandBtn.disabled = true;
    }
    row.appendChild(expandBtn);

    const info = document.createElement('div');
    info.className = 'subject-info';
    info.innerHTML = `
      <div class="subject-name">${escapeHtml(t.name)}</div>
      <div class="subject-meta">${wordCount} từ${kids>0 ? ' · '+kids+' chủ đề con' : ''}</div>
    `;
    row.appendChild(info);

    // Nút "+" thêm từ ngay trong chủ đề này — bấm phát là sang thẳng màn
    // Thêm từ vựng với chủ đề đã được chọn sẵn, khỏi phải bấm chủ đề để lọc
    // rồi mới bấm nút + ở trên cùng rồi mới chọn lại chủ đề trong dropdown.
    const quickAdd = document.createElement('button');
    quickAdd.type = 'button';
    quickAdd.className = 'subject-quickadd';
    quickAdd.textContent = '+';
    quickAdd.setAttribute('aria-label', `Thêm từ vào chủ đề ${t.name}`);
    quickAdd.onclick = (e)=>{
      e.stopPropagation();
      addVocabTopicChoice = t.id;
      editVocabId = null;
      setView('vocab-add');
    };
    row.appendChild(quickAdd);

    row.onclick = ()=>{
      vocabTopicFilter = t.id;
      if(kids>0 && !isOpen) expandedVocabTopics.add(t.id), saveExpandedVocabTopics();
      render();
    };
    attachVocabTopicLongPress(row, t);

    main.appendChild(row);

    if(kids>0 && isOpen){
      renderVocabTopicTree(main, t.id, depth+1);
    }
  });
}

// Bấm giữ 1 chip chủ đề (không áp dụng cho "Tất cả"/"+ Chủ đề mới") →
// mở menu Tạo chủ đề con / Đổi tên / Xoá chủ đề, dùng chung action sheet
// với bộ thẻ thường.
function attachVocabTopicLongPress(chip, topic){
  let timer = null, fired = false;
  chip.addEventListener('pointerdown', ()=>{
    fired = false;
    timer = setTimeout(()=>{
      fired = true;
      if(navigator.vibrate) navigator.vibrate(12);
      actionSheetItems = [
        { icon:'➕', label:'Tạo chủ đề con', onClick: ()=>{
            newVocabTopicParentId = topic.id; editVocabTopicId = null; vocabTopicModalOpen = true; render();
          } },
        { icon:'✏️', label:'Đổi tên chủ đề', onClick: ()=>{
            editVocabTopicId = topic.id; vocabTopicModalOpen = true; render();
          } },
        { icon:'🗑', label:'Xoá chủ đề', danger:true, onClick: async ()=>{
            const removedIds = new Set(vocabTopicSubtreeIds(topic.id));
            deleteVocabTopic(topic.id);
            if(vocabTopicFilter && removedIds.has(vocabTopicFilter)) vocabTopicFilter = null;
            removedIds.forEach(id=>expandedVocabTopics.delete(id));
            saveExpandedVocabTopics();
            await saveData();
            toast('Đã xoá chủ đề ✓');
            render();
          } },
      ];
      render();
    }, 480);
  });
  const cancel = ()=>{ if(timer){ clearTimeout(timer); timer=null; } };
  chip.addEventListener('pointerup', cancel);
  chip.addEventListener('pointerleave', cancel);
  chip.addEventListener('pointercancel', cancel);
  chip.addEventListener('click', (e)=>{ if(fired){ e.preventDefault(); e.stopPropagation(); } });
}

// Danh sách từ chỉ vẽ từng đợt VOCAB_PAGE từ (kéo xuống cuối / bấm "Hiện thêm"
// mới vẽ tiếp) thay vì vẽ cả nghìn từ cùng lúc — vẽ hết là nguyên nhân chính
// gây lag khi kho có nhiều từ. Các tra cứu (đường dẫn chủ đề, họ từ) được
// tính sẵn 1 lần cho cả lượt vẽ, và dùng 1 trình xử lý bấm chung cho cả danh
// sách thay vì gắn riêng cho từng từ.
/* ---------------- Sao lưu / nhập kho từ vựng ---------------- */
// Xuất toàn bộ từ vựng ra file để cất giữ (JSON: đủ cả tiến độ ôn; CSV: bảng
// để mở bằng Excel/Google Sheets) và nhập lại từ file. Khi nhập luôn là GỘP:
// từ nào đã có (trùng chữ) thì bỏ qua, không bao giờ ghi đè hay xoá từ đang có.
function downloadTextFile(filename, text, mime){
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  setTimeout(()=>{ a.remove(); URL.revokeObjectURL(url); }, 1500);
}

function vocabTopicNamePath(id){ return vocabTopicPath(id).map(t=>t.name); }

function exportVocabJson(){
  const payload = {
    app: 'on-tap', kind: 'vocab-backup', version: 1,
    exportedAt: new Date().toISOString(),
    vocab: DATA.vocab, vocabTopics: DATA.vocabTopics, wordFamilies: DATA.wordFamilies
  };
  downloadTextFile('on-tap-tu-vung-' + todayKey() + '.json', JSON.stringify(payload), 'application/json');
  toast('Đã xuất ' + DATA.vocab.length + ' từ (bản sao lưu đầy đủ)');
}

const VOCAB_CSV_COLS = ['word','ipa','pos','meaning','meaningEn','example','mnemonic','topic','family','collocations'];
function csvEscape(v){
  const t = String(v == null ? '' : v);
  return /[",;\n\r\t]/.test(t) ? '"' + t.replace(/"/g,'""') + '"' : t;
}
function exportVocabCsv(){
  const famName = new Map(DATA.wordFamilies.map(f=>[f.id, f.name]));
  const rows = [VOCAB_CSV_COLS.join(',')];
  DATA.vocab.forEach(w=>{
    const topic = w.topicId ? vocabTopicNamePath(w.topicId).join(' > ') : '';
    const colo = (w.collocations||[]).map(c=> c.phrase + (c.meaning ? '=' + c.meaning : '')).join(' ; ');
    rows.push([w.word, w.ipa, w.pos, w.meaning, w.meaningEn, w.example, w.mnemonic, topic, w.familyId ? (famName.get(w.familyId)||'') : '', colo].map(csvEscape).join(','));
  });
  // BOM để Excel đọc đúng tiếng Việt có dấu.
  downloadTextFile('on-tap-tu-vung-' + todayKey() + '.csv', '\ufeff' + rows.join('\r\n'), 'text/csv;charset=utf-8');
  toast('Đã xuất ' + DATA.vocab.length + ' từ ra bảng CSV');
}

function parseCsv(text){
  text = String(text||'').replace(/^\ufeff/, '');
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  // Excel tiếng Việt hay lưu bằng dấu ; hoặc Tab thay vì dấu phẩy → tự đoán theo dòng đầu.
  const delim = [',', ';', '\t'].map(d=>[d, firstLine.split(d).length-1]).sort((a,b)=>b[1]-a[1])[0][0];
  const rows = [];
  let row = [], cell = '', inQ = false;
  const endRow = ()=>{ row.push(cell); cell = ''; if(row.some(c=>c.trim()!=='')) rows.push(row); row = []; };
  for(let i=0; i<text.length; i++){
    const ch = text[i];
    if(inQ){
      if(ch === '"'){ if(text[i+1] === '"'){ cell += '"'; i++; } else inQ = false; }
      else cell += ch;
    } else if(ch === '"') inQ = true;
    else if(ch === delim){ row.push(cell); cell = ''; }
    else if(ch === '\n' || ch === '\r'){ if(ch === '\r' && text[i+1] === '\n') i++; endRow(); }
    else cell += ch;
  }
  if(cell !== '' || row.length) endRow();
  return rows;
}

const CSV_HEADER_ALIASES = {
  word:['word','tu','tuvung','tutienganh'],
  ipa:['ipa','phienam'],
  pos:['pos','loaitu'],
  meaning:['meaning','nghia','nghiatiengviet'],
  meaningEn:['meaningen','nghiatienganh','english','definition'],
  example:['example','vidu','ex'],
  mnemonic:['mnemonic','meonho'],
  topic:['topic','chude'],
  family:['family','hotu'],
  collocations:['collocations','cumtu']
};
function normHeader(h){
  return String(h||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/[^a-z0-9]/g,'');
}

// Cả JSON lẫn CSV đều được quy về cùng 1 dạng "bản ghi nhập" (chủ đề/họ từ đi
// theo TÊN, không theo id) để gộp vào kho hiện có mà không bị trùng id.
function incomingFromJson(text){
  const data = JSON.parse(text);
  if(!data || !Array.isArray(data.vocab)) throw new Error('không phải file sao lưu từ vựng');
  const topics = new Map((data.vocabTopics||[]).map(t=>[t.id, t]));
  const fams = new Map((data.wordFamilies||[]).map(f=>[f.id, f.name]));
  const pathOf = (id)=>{ const p = []; let cur = topics.get(id), guard = 0; while(cur && guard++ < 20){ p.unshift(cur.name); cur = cur.parentId ? topics.get(cur.parentId) : null; } return p; };
  const num = (v)=> (typeof v === 'number' && isFinite(v)) ? v : undefined;
  return data.vocab.filter(w=>w && w.word).map(w=>({
    word:String(w.word), ipa:w.ipa||'', pos:w.pos||'', meaning:w.meaning||'', meaningEn:w.meaningEn||'',
    example:w.example||'', mnemonic:w.mnemonic||'',
    topicPath: w.topicId ? pathOf(w.topicId) : [],
    familyName: w.familyId ? (fams.get(w.familyId)||'') : '',
    collocations: Array.isArray(w.collocations) ? w.collocations.filter(c=>c && c.phrase).map(c=>({phrase:String(c.phrase), meaning:c.meaning||''})) : [],
    srs: { ease:num(w.ease), interval:num(w.interval), reps:num(w.reps), due:num(w.due), lastReview:num(w.lastReview),
           firstSeen:num(w.firstSeen), lapses:num(w.lapses), okStreak:num(w.okStreak), learnStep:num(w.learnStep), relearnInterval:num(w.relearnInterval), leech: w.leech === true ? true : undefined }
  }));
}
function incomingFromCsv(text){
  const rows = parseCsv(text);
  if(rows.length < 2) throw new Error('file trống');
  const idx = {};
  rows[0].forEach((h, i)=>{
    const n = normHeader(h);
    for(const key in CSV_HEADER_ALIASES){ if(idx[key] === undefined && CSV_HEADER_ALIASES[key].indexOf(n) >= 0) idx[key] = i; }
  });
  if(idx.word === undefined || idx.meaning === undefined) throw new Error('cần có cột "word" và "meaning" (hoặc "từ" và "nghĩa") ở dòng đầu');
  const get = (r, key)=> idx[key] === undefined ? '' : String(r[idx[key]] == null ? '' : r[idx[key]]).trim();
  return rows.slice(1).map(r=>({
    word:get(r,'word'), ipa:get(r,'ipa'), pos:get(r,'pos'), meaning:get(r,'meaning'), meaningEn:get(r,'meaningEn'),
    example:get(r,'example'), mnemonic:get(r,'mnemonic'),
    topicPath: get(r,'topic') ? get(r,'topic').split(/\s*[>›]\s*/).filter(Boolean) : [],
    familyName: get(r,'family'),
    collocations: get(r,'collocations') ? get(r,'collocations').split(/\s*;\s*/).filter(Boolean).map(p=>{ const k = p.indexOf('='); return k>0 ? {phrase:p.slice(0,k).trim(), meaning:p.slice(k+1).trim()} : {phrase:p, meaning:''}; }) : [],
    srs: {}
  })).filter(r=>r.word);
}

async function applyVocabImport(incoming){
  const have = new Set(DATA.vocab.map(w=>w.word.trim().toLowerCase()));
  const seen = new Set();
  const fresh = [];
  let dup = 0;
  incoming.forEach(r=>{
    const key = r.word.trim().toLowerCase();
    if(!key) return;
    if(have.has(key) || seen.has(key)){ dup++; return; }
    seen.add(key); fresh.push(r);
  });
  if(fresh.length === 0){
    toast(dup ? 'Cả ' + dup + ' từ trong file đều đã có sẵn — không có gì để thêm' : 'File không có từ hợp lệ nào');
    return;
  }
  const msg = 'File có ' + incoming.length + ' từ.\n\nSẽ THÊM ' + fresh.length + ' từ mới' + (dup ? ', bỏ qua ' + dup + ' từ đã có sẵn' : '') + '.\nTừ đang có trong app không bị thay đổi.\n\nTiếp tục?';
  if(!confirm(msg)) return;

  const topicCache = new Map(), famCache = new Map();
  const topicIdFor = (path)=>{
    if(!path.length) return null;
    let parentId = null;
    for(const name of path){
      const ck = (parentId||'') + '|' + name.toLowerCase();
      let id = topicCache.get(ck);
      if(!id){
        const found = DATA.vocabTopics.find(t=>(t.parentId||null) === parentId && t.name.trim().toLowerCase() === name.trim().toLowerCase());
        if(found) id = found.id;
        else { id = uid(); DATA.vocabTopics.push({ id, name, parentId }); }
        topicCache.set(ck, id);
      }
      parentId = id;
    }
    return parentId;
  };
  const familyIdFor = (name)=>{
    if(!name) return null;
    const k = name.toLowerCase();
    let id = famCache.get(k);
    if(!id){
      const found = DATA.wordFamilies.find(f=>f.name.trim().toLowerCase() === k);
      if(found) id = found.id;
      else { id = uid(); DATA.wordFamilies.push({ id, name }); }
      famCache.set(k, id);
    }
    return id;
  };

  const now = Date.now();
  fresh.forEach(r=>{
    const w = {
      id: uid(), word: r.word.trim(), meaning: r.meaning, meaningEn: r.meaningEn, ipa: r.ipa, pos: r.pos,
      example: r.example, mnemonic: r.mnemonic,
      topicId: topicIdFor(r.topicPath), familyId: familyIdFor(r.familyName),
      collocations: r.collocations.map(c=>({ id: uid(), phrase: c.phrase, meaning: c.meaning })),
      ease: 2.5, interval: 0, reps: 0, due: now
    };
    const sr = r.srs || {};
    ['ease','interval','reps','due','lastReview','firstSeen','lapses','okStreak','learnStep','relearnInterval'].forEach(k=>{ if(sr[k] !== undefined) w[k] = sr[k]; });
    if(sr.leech) w.leech = true;
    DATA.vocab.push(w);
  });
  await saveData();
  render();
  toast('Đã nhập ' + fresh.length + ' từ mới' + (dup ? ' (bỏ qua ' + dup + ' từ trùng)' : '') + ' ✓');
}

function importVocabFromFile(file){
  if(!file) return;
  const reader = new FileReader();
  reader.onload = ()=>{
    try{
      const text = String(reader.result || '');
      const isJson = /\.json$/i.test(file.name) || text.trim().charAt(0) === '{';
      applyVocabImport(isJson ? incomingFromJson(text) : incomingFromCsv(text));
    }catch(e){
      console.error(e);
      toast('Không đọc được file: ' + (e && e.message ? e.message : 'định dạng lạ'));
    }
  };
  reader.onerror = ()=> toast('Không mở được file');
  reader.readAsText(file, 'utf-8');
}

const VOCAB_PAGE = 40;
let vocabListLimit = VOCAB_PAGE;
let _vocabListSig = null;
function renderVocabList(list){
  if(list._io){ try{ list._io.disconnect(); }catch(e){ /* bỏ qua */ } list._io = null; }
  list.innerHTML = '';
  const q = vocabSearch.trim().toLowerCase();
  // Đổi từ khoá tìm / chủ đề lọc → quay về đợt đầu; vẽ lại vì lý do khác thì giữ nguyên số từ đã mở.
  const sig = (vocabTopicFilter||'') + '|' + q;
  if(sig !== _vocabListSig){ _vocabListSig = sig; vocabListLimit = VOCAB_PAGE; }

  let words = DATA.vocab;
  if(vocabTopicFilter){
    const allowed = new Set(vocabTopicSubtreeIds(vocabTopicFilter));
    words = words.filter(w => w.topicId && allowed.has(w.topicId));
  }
  if(q) words = words.filter(w =>
    w.word.toLowerCase().includes(q) || w.meaning.toLowerCase().includes(q)
  );
  words = words.slice().sort((a,b)=>a.due-b.due);

  if(words.length===0){
    list.appendChild(emptyState('🔤', q ? 'Không tìm thấy từ nào phù hợp.' : 'Chưa có từ vựng nào. Nhấn + để thêm từ đầu tiên.'));
    return;
  }

  // Tính sẵn 1 lần: họ từ + số từ mỗi họ, đường dẫn chủ đề.
  const famById = new Map(DATA.wordFamilies.map(f=>[f.id, f]));
  const famCount = new Map();
  DATA.vocab.forEach(w=>{ if(w.familyId) famCount.set(w.familyId, (famCount.get(w.familyId)||0)+1); });
  const pathCache = new Map();
  const pathOf = (id)=>{
    let p = pathCache.get(id);
    if(p === undefined){ p = vocabTopicPath(id).map(t=>t.name).join(' › '); pathCache.set(id, p); }
    return p;
  };

  const makeItem = (w)=>{
    const item = document.createElement('div');
    item.className = 'manage-item';
    item.dataset.id = w.id;
    const topicPath = w.topicId ? pathOf(w.topicId) : '';
    const subInfo = [w.ipa, w.pos, topicPath].filter(Boolean).join('  ·  ');
    const family = w.familyId ? famById.get(w.familyId) : null;
    const familyCount = family ? Math.max(0, (famCount.get(family.id)||1) - 1) : 0;
    item.innerHTML = `
      <div class="mi-top">
        <div>
          ${subInfo ? `<span style="font-size:11px;color:var(--ink-faint)">${escapeHtml(subInfo)}</span>` : ''}
          <div class="mi-front" style="display:flex; align-items:center; gap:6px;">
            <span>${escapeHtml(w.word)}</span>${w.leech ? '<span title="Từ cứng đầu" style="font-size:0.8em;">🩹</span>' : ''}
            <button class="vocab-speak-btn" aria-label="Phát âm" style="font-size:0.7em; line-height:1; border:none; background:transparent; color:var(--ink-faint); cursor:pointer; flex-shrink:0;">🔊</button>
          </div>
          <div class="mi-back">${escapeHtml(w.meaning)}</div>
          ${w.example ? `<div style="font-size:12.5px;color:var(--ink-faint);margin-top:5px;font-style:italic;">${escapeHtml(w.example)}</div>` : ''}
          ${w.collocations && w.collocations.length>0 ? `<div style="display:flex; flex-wrap:wrap; gap:5px; margin-top:6px;">${w.collocations.map(c=>`<span style="font-size:11px; background:var(--bg-elev); border:1px solid var(--line); border-radius:10px; padding:3px 8px; color:var(--ink-soft);" title="${escapeHtml(c.meaning||'')}">🔗 ${escapeHtml(c.phrase)}</span>`).join('')}</div>` : ''}
          ${family ? `<div style="font-size:11px; color:var(--teal); margin-top:5px;">👪 ${escapeHtml(family.name)}${familyCount>0 ? ` · +${familyCount} từ khác` : ''}</div>` : ''}
        </div>
        <button class="mi-del">✕</button>
      </div>
    `;
    return item;
  };

  list.onclick = (e)=>{
    const item = e.target.closest('.manage-item');
    if(!item || !list.contains(item)) return;
    const w = vocabById(item.dataset.id);
    if(!w) return;
    if(e.target.closest('.vocab-speak-btn')){ e.stopPropagation(); speakWord(w.word); return; }
    if(e.target.closest('.mi-del')){ e.stopPropagation(); deleteVocabId = w.id; render(); return; }
    editVocabId = w.id; resetVocabAddDraft(); setView('vocab-add');
  };

  let shown = 0;
  let moreBtn = null;
  const showMore = (upTo)=>{
    const target = Math.min(words.length, upTo);
    const frag = document.createDocumentFragment();
    for(; shown < target; shown++) frag.appendChild(makeItem(words[shown]));
    if(moreBtn){ moreBtn.remove(); moreBtn = null; }
    if(list._io){ try{ list._io.disconnect(); }catch(e){ /* bỏ qua */ } list._io = null; }
    list.appendChild(frag);
    vocabListLimit = Math.max(vocabListLimit, shown);
    if(shown < words.length){
      moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'chip';
      moreBtn.style.cssText = 'width:100%; justify-content:center; text-align:center; padding:12px; margin:8px 0 16px;';
      moreBtn.textContent = 'Hiện thêm ' + Math.min(VOCAB_PAGE, words.length-shown) + ' từ (còn ' + (words.length-shown) + ')';
      moreBtn.onclick = ()=> showMore(shown + VOCAB_PAGE);
      list.appendChild(moreBtn);
      if('IntersectionObserver' in window){
        list._io = new IntersectionObserver((entries)=>{
          if(entries.some(en=>en.isIntersecting)) showMore(shown + VOCAB_PAGE);
        }, { rootMargin:'300px' });
        list._io.observe(moreBtn);
      }
    }
  };
  showMore(Math.max(VOCAB_PAGE, vocabListLimit));
}

/* ---------------- màn Thêm/Sửa từ vựng ---------------- */
// Phát âm 1 từ tiếng Anh bằng giọng đọc có sẵn của trình duyệt (Web Speech
// API) — chạy hoàn toàn trên máy, không gọi mạng nên không dính lỗi CORS
// như phần tra IPA. Nếu thiết bị/trình duyệt không hỗ trợ thì im lặng bỏ
// qua (không toast, không throw) vì đây chỉ là tính năng hỗ trợ thêm.
// Trên điện thoại (Chrome Android, Safari iOS) Web Speech API hay "câm" im lặng vì:
//  - danh sách giọng nạp trễ (getVoices() rỗng cho tới khi có sự kiện voiceschanged);
//  - gọi cancel() rồi speak() liền nhau → lệnh speak bị nuốt mất;
//  - đối tượng utterance bị trình duyệt dọn rác trước khi đọc xong;
//  - bộ máy đọc kẹt ở trạng thái paused;
//  - giọng mặc định cho en-US lỗi/chưa cài dữ liệu sau khi hệ điều hành cập nhật.
// Nên: chọn giọng tiếng Anh cụ thể, giữ tham chiếu, chờ nhịp sau cancel, resume
// khi kẹt, và nếu giọng lỗi thì tự thử giọng tiếng Anh khác 1 lần.
let _ttsVoices = [];
let _ttsUtter = null;
let _ttsWarned = false;
let _ttsLastVoice = '';
let _ttsAudio = null;
// Cài đặt này lưu RIÊNG TỪNG THIẾT BỊ (localStorage, không đồng bộ) vì máy tính
// có thể đọc tốt trong khi điện thoại thì không.
//   auto   : dùng giọng của máy; nếu máy không đọc được thì tự chuyển sang phát âm qua mạng
//   device : chỉ dùng giọng của máy
//   online : luôn phát âm bằng âm thanh tải qua mạng
function ttsSource(){ try{ return localStorage.getItem('tts_source') || 'auto'; }catch(e){ return 'auto'; } }
function setTtsSource(v){ try{ localStorage.setItem('tts_source', v); localStorage.removeItem('tts_online_until'); }catch(e){ /* bỏ qua */ } }

function refreshTtsVoices(){
  try{ _ttsVoices = window.speechSynthesis.getVoices() || []; }catch(e){ _ttsVoices = []; }
}
if('speechSynthesis' in window){
  refreshTtsVoices();
  try{ window.speechSynthesis.addEventListener('voiceschanged', refreshTtsVoices); }
  catch(e){ window.speechSynthesis.onvoiceschanged = refreshTtsVoices; }
}
function pickEnglishVoice(skipName){
  const score = (v)=>{
    const l = (v.lang||'').replace('_','-').toLowerCase();
    let sc = 0;
    if(l==='en-us') sc += 10; else if(l==='en-gb') sc += 5;
    if(v.localService) sc += 3; // giọng cài sẵn trên máy ổn định hơn giọng tải qua mạng
    if(/google|samantha|enhanced|premium/i.test(v.name||'')) sc += 1;
    return sc;
  };
  return _ttsVoices
    .filter(v=>/^en([-_]|$)/i.test(v.lang||'') && v.name!==skipName)
    .sort((x,y)=>score(y)-score(x))[0] || null;
}

// Làm sạch chuỗi trước khi đọc: bỏ ký hiệu mà bộ đọc không hiểu (ngoặc, gạch
// chéo "prep/adv", "~", "…", sb/sth viết tắt) — đây là lý do nhiều cụm từ "lạ"
// bị nguồn phát âm từ chối hoặc đọc im lặng.
function ttsClean(text){
  let t = String(text||'');
  t = t.replace(/\(\s*(?:n|v|adj|adv|prep|conj|pron|det|interj|exclam|phr\.?\s*v|idiom)(?:\s*\/\s*(?:n|v|adj|adv|prep|conj|pron|det))*\.?\s*\)/gi, ' '); // bỏ nhãn loại từ như (n), (v), (prep/adv)
  t = t.replace(/\bsb\b\.?/gi, 'somebody').replace(/\bsth\b\.?/gi, 'something');
  t = t.replace(/[()\[\]{}<>~…\/\\|*_=+#@^"“”]/g, ' ').replace(/\.{2,}/g, ' ');
  t = t.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  if(t.length > 180){ t = t.slice(0, 180); const sp = t.lastIndexOf(' '); if(sp > 40) t = t.slice(0, sp); }
  return t;
}

// Đường dự phòng: phát file âm thanh phát âm (giọng Mỹ) tải qua mạng bằng thẻ
// <audio> — không dùng bộ đọc của máy nên chạy được cả khi máy hỏng TTS.
// Mỗi nguồn được KIỂM TRA xem có thật sự phát ra tiếng không (có nguồn trả về
// file rỗng/quá ngắn cho từ lạ mà không báo lỗi) — không thì sang nguồn kế tiếp.
// Hết nguồn mà là cụm nhiều từ thì đọc lần lượt từng từ.
let _ttsPlayToken = 0;
let _ttsAudioWarnedAt = 0;
function ttsAudioUrls(text){
  const enc = encodeURIComponent(text);
  const google = (client)=>'https://translate.google.com/translate_tts?ie=UTF-8&tl=en&total=1&idx=0&textlen=' + text.length + '&client=' + client + '&q=' + enc;
  const youdao = 'https://dict.youdao.com/dictvoice?audio=' + enc + '&type=2';
  // Từ đơn thông thường: Youdao (giọng tự nhiên) trước; cụm/từ lạ: Google (đọc được chuỗi bất kỳ) trước.
  return /^[A-Za-z'-]+$/.test(text)
    ? [youdao, google('tw-ob'), google('gtx')]
    : [google('tw-ob'), google('gtx'), youdao];
}
function playOneSource(url, token){
  return new Promise((resolve)=>{
    const a = new Audio();
    let done = false, played = false;
    const finish = (ok)=>{ if(done) return; done = true; clearTimeout(timer); resolve(ok); };
    const timer = setTimeout(()=>{ try{ a.pause(); }catch(e){ /* bỏ qua */ } finish(false); }, 7000); // 7 giây chưa phát được → bỏ
    a.preload = 'auto';
    a.onerror = ()=> finish(false);
    a.onplaying = ()=>{ played = true; clearTimeout(timer); };
    a.onloadedmetadata = ()=>{ if(isFinite(a.duration) && a.duration < 0.25){ try{ a.pause(); }catch(e){ /* bỏ qua */ } finish(false); } };
    a.onended = ()=> finish(played && a.currentTime >= 0.2);
    a.onpause = ()=>{ if(!a.ended && token !== _ttsPlayToken) finish(true); }; // bị lệnh phát mới ngắt
    _ttsAudio = a;
    a.src = url;
    const p = a.play();
    if(p && p.catch) p.catch((err)=>{
      // Chưa chạm màn hình → trình duyệt chặn tự phát: không phải lỗi nguồn, đừng thử tiếp.
      finish(!!(err && err.name === 'NotAllowedError'));
    });
  });
}
// Trả về true nếu đã phát được (hoặc bị lệnh phát mới thay thế / bị trình duyệt chặn
// tự phát), false nếu mọi nguồn đều không phát ra tiếng — để chế độ Tự động còn
// biết đường chuyển sang giọng của máy.
async function speakViaAudio(text, opts){
  const silent = !!(opts && opts.silent);
  const w = ttsClean(text);
  if(!w) return true;
  const token = ++_ttsPlayToken;
  if(_ttsAudio){ try{ _ttsAudio.pause(); }catch(e){ /* bỏ qua */ } }
  const tryAll = async (t)=>{
    for(const url of ttsAudioUrls(t)){
      if(token !== _ttsPlayToken) return true;
      if(await playOneSource(url, token)) return true;
    }
    return false;
  };
  if(await tryAll(w)) return true;
  const parts = w.split(' ').filter(Boolean);
  if(parts.length > 1){
    let any = false;
    for(const part of parts){
      if(token !== _ttsPlayToken) return true;
      if(await tryAll(part)) any = true;
    }
    if(any) return true;
  }
  if(!silent && token === _ttsPlayToken && Date.now() - _ttsAudioWarnedAt > 6000){
    _ttsAudioWarnedAt = Date.now();
    toast('Không có giọng đọc cho "' + w.slice(0, 24) + '" — kiểm tra mạng/âm lượng');
  }
  return false;
}

// Giọng của máy (Web Speech API).
function speakViaDevice(w, src, _retry){
  if(!('speechSynthesis' in window)){
    if(!_ttsWarned){ _ttsWarned = true; toast('Máy này không có giọng đọc — kiểm tra mạng để phát qua mạng'); }
    return;
  }
  const synth = window.speechSynthesis;
  try{
    if(!_ttsVoices.length) refreshTtsVoices();
    if(synth.paused) synth.resume();
    const busy = synth.speaking || synth.pending;
    if(busy) synth.cancel(); // huỷ câu đang đọc dở nếu bấm liên tiếp/đổi thẻ nhanh
    const doSpeak = ()=>{
      const utter = new SpeechSynthesisUtterance(w);
      utter.lang = 'en-US';
      utter.rate = 0.95;
      const v = pickEnglishVoice(_retry && _retry.skip);
      if(v){ utter.voice = v; utter.lang = v.lang; }
      _ttsLastVoice = v ? v.name + ' (' + v.lang + ')' : 'mặc định';
      let started = false, failed = false;
      const fail = (why)=>{
        if(failed) return;
        failed = true;
        console.warn('[TTS] giọng máy không phát được:', why, v && v.name);
        try{ synth.cancel(); }catch(e){ /* bỏ qua */ }
        if(!_retry){ speakViaDevice(w, src, { skip: v ? v.name : '' }); return; } // thử giọng khác 1 lần
        if(!_ttsWarned){
          _ttsWarned = true;
          toast(src==='auto'
            ? 'Không phát âm được — kiểm tra mạng, âm lượng và giọng đọc của máy'
            : 'Giọng đọc của máy không hoạt động — thử chọn "Qua mạng" ở Cài đặt');
        }
      };
      utter.onstart = ()=>{ started = true; };
      utter.onerror = (ev)=>{
        const err = ev && ev.error;
        if(err==='interrupted' || err==='canceled') return;
        fail(err || 'error');
      };
      _ttsUtter = utter; // giữ tham chiếu để không bị dọn rác giữa chừng
      synth.speak(utter);
      // Bộ đọc kẹt (không báo lỗi mà cũng không bắt đầu): sau ~2 giây coi như lỗi.
      setTimeout(()=>{ if(!started && _ttsUtter===utter) fail('no-start'); }, 2000);
    };
    if(busy) setTimeout(doSpeak, 80); else doSpeak();
  }catch(e){ /* một số trình duyệt/thiết bị chặn TTS — bỏ qua */ }
}

// Tự động: ƯU TIÊN phát qua mạng; không có mạng / mọi nguồn đều không đọc được
// thì mới dùng giọng của máy. Nếu vừa thất bại hết nguồn mạng thì 1 phút sau đó
// đi thẳng giọng máy (đỡ chờ lại từng nguồn lúc mạng đang kém).
let _ttsOnlineDownUntil = 0;
function speakWord(text){
  const w = ttsClean(text);
  if(!w) return;
  const src = ttsSource();
  if(src==='online'){ speakViaAudio(w); return; }
  if(src==='device'){ speakViaDevice(w, 'device'); return; }
  if(navigator.onLine===false || Date.now() < _ttsOnlineDownUntil){ speakViaDevice(w, 'auto'); return; }
  speakViaAudio(w, { silent:true }).then((ok)=>{
    if(ok===false){
      _ttsOnlineDownUntil = Date.now() + 60000;
      speakViaDevice(w, 'auto');
    }
  });
}

// Tự động tra phiên âm IPA cho 1 từ tiếng Anh. Có 2 nguồn, ưu tiên nguồn 1:
//
// 1) BỘ TỪ ĐIỂN IPA LỚN, TẢI VỀ MÁY (ipa-dict, dự án mã nguồn mở rút trích
//    từ Wiktionary — ~135.000 mục từ tiếng Anh-Mỹ, nhiều hơn hẳn so với
//    dictionaryapi.dev). File này được tải 1 LẦN qua CDN jsDelivr (CDN này
//    có bật CORS sẵn nên không gặp lỗi như api.dictionaryapi.dev), sau đó
//    Service Worker cache lại y như các file "shell" khác — từ lần dùng
//    sau app tra hoàn toàn OFFLINE, tức thì, không cần gọi mạng nữa.
// 2) Nếu từ không có trong bộ từ điển tải về (từ hiếm/từ lóng/tên riêng...)
//    mới gọi tới API dictionaryapi.dev như phương án dự phòng.
//
// Mọi lỗi (mất mạng, từ không có...) đều bỏ qua lặng lẽ, để người dùng tự
// gõ tay như trước giờ — không chặn việc lưu từ.
const IPA_DICT_URL = 'https://cdn.jsdelivr.net/gh/open-dict-data/ipa-dict@master/data/en_US.txt';
let ipaBigDictMap = null;       // Map<word thường, "/ipa/"> sau khi tải+parse xong
let ipaBigDictLoadPromise = null;

function fetchWithTimeout(url, ms){
  const ctrl = new AbortController();
  const timer = setTimeout(()=>ctrl.abort(), ms);
  return fetch(url, { signal: ctrl.signal }).finally(()=>clearTimeout(timer));
}

// Tải + parse file "word[TAB]/ipa1/, /ipa2/" (mỗi dòng 1 từ). Một số từ có
// nhiều cách phát âm cách nhau bởi ", " — chỉ lấy cách phát âm đầu tiên.
async function loadIpaBigDict(){
  if(ipaBigDictMap) return ipaBigDictMap;
  if(ipaBigDictLoadPromise) return ipaBigDictLoadPromise;
  ipaBigDictLoadPromise = (async ()=>{
    try{
      const res = await fetchWithTimeout(IPA_DICT_URL, 15000);
      if(!res.ok) throw new Error('bad status ' + res.status);
      const text = await res.text();
      const map = new Map();
      const allLines = text.split('\n');
      for(let li = 0; li < allLines.length; li++){
        // Cứ ~6000 dòng lại nhường luồng chính 1 nhịp để app không bị đứng hình
        // khi đang dựng bộ từ điển 135.000 từ (nhất là trên điện thoại).
        if(li % 6000 === 5999) await new Promise(r=>setTimeout(r,0));
        const line = allLines[li];
        const tab = line.indexOf('\t');
        if(tab < 0) continue;
        const word = line.slice(0, tab).trim().toLowerCase();
        let ipa = line.slice(tab + 1).trim();
        if(!word || !ipa) continue;
        const comma = ipa.indexOf(',');
        if(comma > -1) ipa = ipa.slice(0, comma).trim();
        map.set(word, ipa);
      }
      ipaBigDictMap = map;
      return map;
    }catch(e){
      ipaBigDictLoadPromise = null; // cho phép thử tải lại ở lần tra tiếp theo
      return null;
    }
  })();
  return ipaBigDictLoadPromise;
}

// Tải trước bộ từ điển ngay khi app khởi động (không chặn UI) để lần đầu
// bấm "Tự động điền phiên âm" đã có sẵn, tra tức thì.
// Chờ app rảnh (vài giây sau khi mở) mới tải/dựng từ điển, tránh tranh CPU với
// lúc app đang vẽ màn hình đầu tiên.
function preloadIpaBigDict(){
  const go = ()=>{ loadIpaBigDict(); };
  if('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 8000 });
  else setTimeout(go, 3000);
}

async function parseIpaFromDictionaryApiResponse(res){
  if(!res.ok) return null;
  const data = await res.json();
  if(!Array.isArray(data)) return null;
  for(const entry of data){
    if(entry.phonetic) return entry.phonetic;
    if(Array.isArray(entry.phonetics)){
      const withText = entry.phonetics.find(p=>p.text);
      if(withText) return withText.text;
    }
  }
  return null;
}

// ---- Ghép phiên âm cho CỤM TỪ / TỪ GHÉP từ bộ từ điển IPA đã tải về (offline) ----
// - Cụm có khoảng trắng hoặc gạch nối ("ice cream", "well-known"): tra từng
//   từ rồi ghép lại.
// - Từ ghép viết liền ("toothbrush"): thử mọi điểm cắt thành 2 phần mà cả 2
//   đều có trong từ điển, chọn điểm cắt cân đối nhất; trọng âm chính chỉ
//   giữ ở phần đầu (phần sau hạ thành trọng âm phụ ˌ) — đúng với đa số từ ghép.
// Kết quả chỉ là GỢI Ý (trọng âm có thể lệch) nên lastIpaComposed = true để
// giao diện nhắc người dùng kiểm tra lại.
let lastIpaComposed = false;
function ipaStripSlashes(s){ return String(s).replace(/^\/|\/$/g, ''); }
function composeClosedCompoundIpa(map, w){
  if(w.length < 6) return null;
  let best = null, bestScore = 0;
  for(let i=3; i<=w.length-3; i++){
    const a = w.slice(0,i), b = w.slice(i);
    const ia = map.get(a), ib = map.get(b);
    if(ia && ib){
      const score = Math.min(a.length, b.length);
      if(score > bestScore){ bestScore = score; best = [ia, ib]; }
    }
  }
  if(!best) return null;
  return '/' + ipaStripSlashes(best[0]) + ipaStripSlashes(best[1]).replace(/ˈ/g, 'ˌ') + '/';
}
function composeIpaFromDict(map, text){
  const t = (text||'').trim().toLowerCase();
  if(!t) return null;
  if(/[\s\-]/.test(t)){
    const parts = t.split(/[\s\-]+/).filter(Boolean);
    if(parts.length < 2) return null;
    const out = [];
    for(const part of parts){
      const v = map.get(part) || composeClosedCompoundIpa(map, part);
      if(!v) return null;
      out.push(ipaStripSlashes(v));
    }
    return '/' + out.join(/\s/.test(t) ? ' ' : '') + '/';
  }
  return composeClosedCompoundIpa(map, t);
}

async function fetchIpaFor(word){
  const w = (word||'').trim();
  if(!w) return null;
  const wLower = w.toLowerCase();

  // Nguồn 1: bộ từ điển lớn đã tải về máy — tra tức thì, không cần mạng.
  const bigDict = await loadIpaBigDict();
  lastIpaComposed = false;
  if(bigDict && bigDict.has(wLower)) return bigDict.get(wLower);

  // Cụm từ / từ ghép không có sẵn nguyên cụm → thử ghép từ các từ thành phần.
  if(bigDict){
    const composed = composeIpaFromDict(bigDict, wLower);
    if(composed){ lastIpaComposed = true; return composed; }
  }

  // Nguồn 2 (dự phòng): API trực tuyến, dùng khi từ không có trong bộ từ
  // điển lớn ở trên. dictionaryapi.dev thỉnh thoảng quá tải và trả lỗi 522
  // (Cloudflare: server gốc không phản hồi kịp) — lúc đó trình duyệt hay
  // hiển thị NHẦM thành lỗi "CORS policy", dù bản chất là server tạm sập.
  const apiUrl = 'https://api.dictionaryapi.dev/api/v2/entries/en/' + encodeURIComponent(w);
  try{
    const res = await fetchWithTimeout(apiUrl, 6000);
    const ipa = await parseIpaFromDictionaryApiResponse(res);
    if(ipa) return ipa;
  }catch(e){ /* lỗi mạng/CORS/timeout — thử qua proxy dự phòng bên dưới */ }

  try{
    const proxyUrl = 'https://api.allorigins.win/raw?url=' + encodeURIComponent(apiUrl);
    const res = await fetchWithTimeout(proxyUrl, 8000);
    const ipa = await parseIpaFromDictionaryApiResponse(res);
    if(ipa) return ipa;
  }catch(e){ /* offline hoặc cả hai nguồn đều lỗi — im lặng bỏ qua */ }

  return null;
}

// Tự động dịch nghĩa tiếng Việt cho 1 từ/cụm từ tiếng Anh. Đây là bản dịch
// MÁY (không phải từ điển có định nghĩa/nhiều nghĩa như "Nghĩa" người dùng
// tự gõ), nên chỉ dùng để GỢI Ý điền nhanh — vẫn nên xem/sửa lại cho sát
// nghĩa/văn cảnh, nhất là với từ đa nghĩa.
//
// Có 2 nguồn, ưu tiên nguồn 1:
// 1) Endpoint dịch không chính thức của Google Translate (client=gtx) —
//    dùng chung với tiện ích mở rộng "Google Dịch" trên Chrome, không cần
//    khoá API, có hỗ trợ CORS gọi thẳng từ trình duyệt, hạn mức dùng
//    thoải mái hơn nhiều so với nguồn 2 nên ưu tiên dùng trước.
// 2) MyMemory (dự phòng khi nguồn 1 lỗi) — dịch vụ dịch miễn phí, không
//    cần khoá, nhưng người dùng ẩn danh chỉ được ~5.000 ký tự/NGÀY, tính
//    theo địa chỉ IP. Ở Việt Nam nhiều nhà mạng di động dùng chung 1 địa
//    chỉ IP cho rất nhiều người dùng (CGNAT) nên hạn mức này có thể bị
//    người khác dùng hết từ trước — lúc đó MyMemory trả lỗi (HTTP 403 hoặc
//    kèm dòng "MYMEMORY WARNING..."), không liên quan gì đến việc từ đó
//    có đơn giản hay không.
async function fetchMeaningFor(word){
  const w = (word||'').trim();
  if(!w) return null;

  // Nguồn 1: Google Translate (endpoint không chính thức, client=gtx).
  try{
    const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=vi&dt=t&q=' + encodeURIComponent(w);
    const res = await fetchWithTimeout(url, 8000);
    if(res.ok){
      const data = await res.json();
      // Dạng trả về: [[["Xin chào","hello",null,null,1]], null, "en"]
      // — ghép các đoạn dịch lại (câu dài Google có thể tách nhiều đoạn).
      if(Array.isArray(data) && Array.isArray(data[0])){
        const joined = data[0].map(seg => (Array.isArray(seg) ? seg[0] : '')).join('').trim();
        if(joined && joined.toLowerCase() !== w.toLowerCase()) return joined;
      }
    }
  }catch(e){ /* lỗi mạng/CORS/timeout — thử nguồn dự phòng bên dưới */ }

  // Nguồn 2 (dự phòng): MyMemory.
  try{
    const url = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(w) + '&langpair=en|vi';
    const res = await fetchWithTimeout(url, 8000);
    if(res.ok){
      const data = await res.json();
      const translated = data && data.responseData && data.responseData.translatedText;
      const cleaned = (translated || '').trim();
      // Bỏ qua các kết quả rõ ràng là lỗi/không dịch được (API trả nguyên
      // văn từ gốc, hoặc thông báo lỗi/hết hạn mức thay vì bản dịch thật).
      const looksLikeError = !cleaned
        || cleaned.toLowerCase() === w.toLowerCase()
        || /no translation|invalid|query length limit|mymemory warning|quota/i.test(cleaned)
        || (data.responseStatus && Number(data.responseStatus) !== 200);
      if(!looksLikeError) return cleaned;
    }
  }catch(e){ /* offline hoặc cả hai nguồn đều lỗi — im lặng bỏ qua */ }

  return null;
}

// Tra TỪ LOẠI + nghĩa tiếng Anh theo từng từ loại bằng dictionaryapi.dev
// (miễn phí, không cần khoá). Trả về mảng [{pos:'n.', def:'...', example:'...'}],
// mỗi từ loại lấy nghĩa đầu tiên. Lỗi mạng/không có từ → null.
const POS_LABEL_MAP = {noun:'n.', verb:'v.', adjective:'adj.', adverb:'adv.', preposition:'prep.', pronoun:'pron.', conjunction:'conj.', interjection:'interj.', exclamation:'interj.', article:'art.', determiner:'det.', numeral:'num.', particle:'part.'};
async function fetchWordInfo(word){
  const w = (word||'').trim();
  if(!w) return null;
  const apiUrl = 'https://api.dictionaryapi.dev/api/v2/entries/en/' + encodeURIComponent(w);
  const tryFetch = async (url, ms)=>{
    try{
      const res = await fetchWithTimeout(url, ms);
      if(!res.ok) return null;
      const d = await res.json();
      return Array.isArray(d) ? d : null;
    }catch(e){ return null; }
  };
  const data = (await tryFetch(apiUrl, 6000)) || (await tryFetch('https://api.allorigins.win/raw?url=' + encodeURIComponent(apiUrl), 8000));
  if(!data) return null;
  const byPos = new Map();
  for(const entry of data){
    for(const m of (entry.meanings || [])){
      const raw = (m.partOfSpeech || '').toLowerCase();
      const pos = POS_LABEL_MAP[raw] || raw;
      if(!pos || byPos.has(pos)) continue;
      const d = (m.definitions || [])[0];
      if(!d || !d.definition) continue;
      byPos.set(pos, { pos, def: d.definition, example: d.example || '' });
    }
  }
  return Array.from(byPos.values());
}

// Gợi ý nghĩa tiếng Việt CHO TỪNG LOẠI TỪ: dịch kèm "dấu hiệu" loại từ để máy
// dịch đúng nghĩa (động từ → "to run", danh từ → "the run"), rồi bỏ các tiền
// tố thừa. Không dịch được thì dịch nguyên câu định nghĩa tiếng Anh.
async function guessMeaningForPos(w, item){
  let vi = null;
  if(['n.','v.','adj.','adv.'].includes(item.pos)){
    const hint = item.pos==='v.' ? 'to ' + w : item.pos==='n.' ? 'the ' + w : w;
    vi = await fetchMeaningFor(hint);
    if(vi) vi = vi.replace(/^(để|phải|cái|việc)\s+/i, '').trim();
  }
  if(!vi) vi = await fetchMeaningFor(item.def);
  return vi;
}

// Gợi ý HỌ TỪ bằng quy tắc hậu tố, chỉ giữ từ CÓ THẬT trong bộ từ điển IPA
// (~135.000 từ) — miễn phí, offline. Chỉ là gợi ý, sẽ sót vài từ bất quy tắc.
const FAMILY_SUFFIXES = [
  ['tion','n.'],['sion','n.'],['ion','n.'],['ment','n.'],['ness','n.'],['ity','n.'],['ance','n.'],['ence','n.'],
  ['er','n.'],['or','n.'],['ist','n.'],['ism','n.'],['ship','n.'],['hood','n.'],['dom','n.'],['ure','n.'],
  ['ful','adj.'],['less','adj.'],['able','adj.'],['ible','adj.'],['ive','adj.'],['al','adj.'],['ous','adj.'],
  ['ic','adj.'],['ish','adj.'],['ent','adj.'],['ant','adj.'],['y','adj.'],
  ['ly','adv.'],['ize','v.'],['ise','v.'],['ify','v.'],['en','v.']
];
function wordFamilyCandidates(word){
  const map = ipaBigDictMap;
  const w = (word||'').trim().toLowerCase();
  if(!map || !/^[a-z]{3,}$/.test(w)) return null;
  const has = (x)=> x.length >= 3 && map.has(x);
  // 1) tìm các "gốc" khả dĩ bằng cách bỏ hậu tố khỏi từ đang nhập
  const bases = new Set([w]);
  for(const [suf] of FAMILY_SUFFIXES){
    if(w.length > suf.length + 2 && w.endsWith(suf)){
      const stem = w.slice(0, -suf.length);
      const variants = [stem, stem + 'e', stem + 'ate', stem.replace(/i$/, 'y'), stem.replace(/s$/, 'de')];
      if(/(.)\1$/.test(stem)) variants.push(stem.slice(0, -1));
      variants.forEach(v=>{ if(has(v)) bases.add(v); });
    }
  }
  // 2) từ mỗi gốc, thêm hậu tố và giữ lại những từ có thật
  const found = new Map(); // word -> pos đoán theo hậu tố
  bases.forEach(b=>{
    if(b !== w) found.set(b, '');
    for(const [suf, pos] of FAMILY_SUFFIXES){
      const forms = [b + suf, b.replace(/e$/, '') + suf, b.replace(/y$/, 'i') + suf];
      if(/[^aeiou][aeiou][^aeiouwxy]$/.test(b)) forms.push(b + b.slice(-1) + suf);
      if(/de$/.test(b)) forms.push(b.slice(0,-2) + suf.replace(/^(ion|ive)$/, 's$1').replace(/^tion$/, 'sion'));
      forms.forEach(f=>{
        if(f !== w && has(f) && !found.has(f)) found.set(f, pos);
      });
    }
  });
  // vòng 2: tính từ thêm -ly thành trạng từ (decisive → decisively)
  Array.from(found.entries()).forEach(([fw, fp])=>{
    if(fp === 'adj.'){
      const adv = fw.replace(/(ic)$/, '$1al') + 'ly';
      [fw + 'ly', fw.replace(/le$/, 'ly'), adv].forEach(f=>{ if(f !== w && has(f) && !found.has(f)) found.set(f, 'adv.'); });
    }
  });
  const items = Array.from(found.entries()).slice(0, 12).map(([word,pos])=>({ word, pos, ipa: map.get(word) || '' }));
  if(!items.length) return null;
  const root = Array.from(bases).sort((a,b)=>a.length-b.length)[0];
  return { root, items };
}

/* ---------------- Thêm NHIỀU từ cùng lúc ---------------- */
// Dán danh sách (mỗi dòng 1 từ/cụm) → app tự tra phiên âm, loại từ, nghĩa cho
// từng dòng → bạn xem lại/sửa/bỏ chọn → lưu 1 lượt. Dòng dạng "word - nghĩa"
// (hoặc "word = nghĩa") thì dùng luôn nghĩa bạn gõ, không dịch máy.
let vocabBulkText = '';
let vocabBulkRows = [];        // {id, word, pos, ipa, meaning, composed, dup, selected}
let vocabBulkBusy = false;
let vocabBulkTopic = null;
let vocabBulkProgress = '';
let vocabBulkQuick = false;      // lượt hiện tại là nhập nhanh (không tra mạng)
let vocabBulkRemaining = '';     // phần chưa xử lý khi dán hơn 20 từ

function parseBulkLines(text){
  const seen = new Set();
  const out = [];
  String(text||'').split(/\r?\n/).forEach(raw=>{
    const line = raw.trim();
    if(!line) return;
    const m = line.split(/\s+[-–—=:]\s+|\s*=\s*/);
    const word = (m[0]||'').trim();
    const meaning = m.slice(1).join(' - ').trim();
    const key = word.toLowerCase();
    if(!word || seen.has(key)) return;
    seen.add(key);
    out.push({ word, meaning });
  });
  return out;
}

// Nhập nhanh: dán theo mẫu
//   tourism /ˈtʊə.rɪ.zəm/ (n): Ngành du lịch.
//   Ex: Tourism plays a crucial role. (Du lịch đóng vai trò quan trọng.)
// → tách sẵn Từ, Phiên âm, Loại từ, Nghĩa, Ví dụ — không cần tra mạng.
const QUICK_IMPORT_MAX = 20;
function parseQuickEntries(text){
  const lines = String(text||'').split(/\r?\n/);
  const exRe = /^\s*(?:ex|eg|e\.g\.|example|ví dụ|vd)\s*[:：]\s*(.*)$/i;
  const enRe = /^\s*(?:nghĩa\s*(?:tiếng\s*)?(?:anh|ta)|english(?:\s*meaning)?|definition|def|en)\s*[:：]\s*(.*)$/i;
  const headRe = /^\s*([^:：\/\[(]+?)\s*(\/[^\/]+\/|\[[^\]]+\])?\s*(?:\(([^)]*)\))?\s*[:：]\s*(.+?)\s*$/;
  const entries = [];
  let cur = null;
  lines.forEach((raw, i)=>{
    if(!raw.trim()) return;
    const ex = raw.match(exRe);
    if(ex){ if(cur) cur.example = (cur.example ? cur.example+' ' : '') + ex[1].trim(); return; }
    const en = raw.match(enRe);
    if(en){ if(cur) cur.meaningEn = (cur.meaningEn ? cur.meaningEn+' ' : '') + en[1].trim(); return; }
    const h = raw.match(headRe);
    if(h && (h[2] || h[3] || h[1].trim().split(/\s+/).length <= 4)){
      cur = { word:h[1].trim(), ipa:(h[2]||'').trim(), pos:(h[3]||'').trim(), meaning:h[4].trim(), meaningEn:'', example:'', line:i };
      entries.push(cur);
    } else if(cur && !cur.example && !cur.meaningEn){
      cur.meaning += ' ' + raw.trim(); // dòng nghĩa bị xuống dòng
    }
  });
  return entries.filter(e=>e.word && e.meaning && (e.ipa || e.pos || e.example || e.meaningEn));
}

async function lookupBulkEntry(entry){
  const w = entry.word;
  const lower = w.toLowerCase();
  const row = { id: uid(), word: w, pos: '', ipa: '', meaning: entry.meaning || '', composed: false, dup: false, selected: true };
  // Phiên âm: từ điển offline → ghép cụm → API dự phòng (không dùng cờ toàn cục vì chạy song song)
  const dict = await loadIpaBigDict();
  if(dict && dict.has(lower)) row.ipa = dict.get(lower);
  else if(dict){
    const comp = composeIpaFromDict(dict, lower);
    if(comp){ row.ipa = comp; row.composed = true; }
  }
  if(!row.ipa){ try{ row.ipa = (await fetchIpaFor(w)) || ''; }catch(e){ /* bỏ qua */ } }
  // Loại từ + nghĩa
  let info = null;
  try{ info = await fetchWordInfo(w); }catch(e){ /* bỏ qua */ }
  if(info && info.length){
    row.pos = info[0].pos;
    if(!row.meaning){ try{ row.meaning = (await guessMeaningForPos(w, info[0])) || ''; }catch(e){ /* bỏ qua */ } }
  }
  if(!row.meaning){ try{ row.meaning = (await fetchMeaningFor(w)) || ''; }catch(e){ /* bỏ qua */ } }
  return row;
}

/* ---------------- THỐNG KÊ TỪ VỰNG ---------------- */
// Mức độ thuộc của từng từ: mới (chưa học) / đang học / thuộc chắc (khoảng cách
// ôn lại từ VOCAB_MATURE_DAYS ngày trở lên — nghĩa là đã nhớ lâu dài).
const VOCAB_MATURE_DAYS = 21;
function vocabLevelOf(w){
  if(w.lastReview === undefined && !((w.reps||0) > 0)) return 'new';
  return (w.interval||0) >= VOCAB_MATURE_DAYS ? 'mature' : 'learning';
}
function levelBarHtml(c, height){
  const t = c.total || 1;
  const seg = (n, color)=> n>0 ? `<div style="width:${(n/t*100).toFixed(2)}%; background:${color};"></div>` : '';
  return `<div style="display:flex; height:${height||10}px; border-radius:6px; overflow:hidden; background:var(--line);">${seg(c.mature,'var(--teal)')}${seg(c.learning,'#e0b050')}${seg(c.new,'var(--line)')}</div>`;
}
// Gom số liệu theo từng chủ đề (tính cả chủ đề con), 1 lượt duy nhất.
function vocabTopicLevelTotals(){
  const blank = ()=>({ total:0, new:0, learning:0, mature:0, leech:0 });
  const direct = new Map();
  const none = blank();
  DATA.vocab.forEach(w=>{
    const c = w.topicId ? (direct.get(w.topicId) || (direct.set(w.topicId, blank()), direct.get(w.topicId))) : none;
    c.total++; c[vocabLevelOf(w)]++; if(w.leech) c.leech++;
  });
  const memo = new Map();
  const sum = (id)=>{
    if(memo.has(id)) return memo.get(id);
    const acc = Object.assign(blank(), direct.get(id) || {});
    memo.set(id, acc); // chặn vòng lặp nếu dữ liệu chủ đề lỗi
    childVocabTopics(id).forEach(ch=>{ const r = sum(ch.id); acc.total+=r.total; acc.new+=r.new; acc.learning+=r.learning; acc.mature+=r.mature; acc.leech+=r.leech; });
    return acc;
  };
  DATA.vocabTopics.forEach(t=>sum(t.id));
  return { byTopic: memo, none };
}

function renderVocabStats(){
  const wrap = document.createElement('div');
  wrap.style.display = 'contents';

  const header = document.createElement('header');
  header.className = 'topbar';
  header.innerHTML = `<h1 class="display">Thống kê từ vựng</h1>`;
  wrap.appendChild(header);

  const main = document.createElement('main');
  const back = document.createElement('button');
  back.className = 'back-link'; back.textContent = '← Quay lại';
  back.onclick = ()=> setView('vocab');
  main.appendChild(back);

  const total = DATA.vocab.length;
  if(total === 0){
    main.appendChild(emptyState('📊', 'Chưa có từ vựng nào để thống kê.'));
    wrap.appendChild(main);
    return wrap;
  }

  const card = (html)=>{
    const d = document.createElement('div');
    d.style.cssText = 'margin:0 16px 14px; padding:14px 16px; background:var(--bg-elev); border:1px solid var(--line); border-radius:14px;';
    d.innerHTML = html;
    main.appendChild(d);
    return d;
  };
  const dot = (color)=> `<span style="display:inline-block; width:10px; height:10px; border-radius:3px; background:${color}; margin-right:8px;"></span>`;
  const pct = (n, t)=> t ? Math.round(n/t*100) : 0;

  // ---- 1. Mức độ thuộc ----
  const cnt = { total, new:0, learning:0, mature:0, leech:0 };
  DATA.vocab.forEach(w=>{ cnt[vocabLevelOf(w)]++; if(w.leech) cnt.leech++; });
  const learned = cnt.learning + cnt.mature;
  card(`
    <div style="font-weight:600; margin-bottom:2px;">Mức độ thuộc</div>
    <div style="font-size:12.5px; color:var(--ink-faint); margin-bottom:10px;">Đã học <b>${learned}</b>/${total} từ (${pct(learned,total)}%) · thuộc chắc <b>${cnt.mature}</b> từ (${pct(cnt.mature,total)}%)</div>
    ${levelBarHtml(cnt, 14)}
    <div style="margin-top:12px; font-size:13.5px; line-height:1.9;">
      <div>${dot('var(--teal)')}<b>Thuộc chắc</b>: ${cnt.mature} từ <span style="color:var(--ink-faint);">· ôn lại cách từ ${VOCAB_MATURE_DAYS} ngày trở lên</span></div>
      <div>${dot('#e0b050')}<b>Đang học</b>: ${cnt.learning} từ <span style="color:var(--ink-faint);">· đã học, còn cần ôn dày</span></div>
      <div>${dot('var(--line)')}<b>Chưa học</b>: ${cnt.new} từ</div>
      ${cnt.leech>0 ? `<div>🩹 <b>Từ cứng đầu</b>: ${cnt.leech} từ <span style="color:var(--ink-faint);">· nằm trong các nhóm trên</span></div>` : ''}
    </div>
  `);

  // ---- 2. Hoạt động 14 ngày ----
  const log = (DATA.progress && DATA.progress.vocabLog) || {};
  const days = [];
  for(let i=13; i>=0; i--){ const d = new Date(); d.setDate(d.getDate()-i); days.push({ date:d, key:dateKey(d) }); }
  days.forEach(x=>{ x.e = log[x.key] || { n:0, ok:0, fresh:0 }; });
  const last7 = days.slice(7);
  const n7 = last7.reduce((a,x)=>a+x.e.n, 0);
  const ok7 = last7.reduce((a,x)=>a+x.e.ok, 0);
  const sevenAgo = new Date(); sevenAgo.setDate(sevenAgo.getDate()-6); sevenAgo.setHours(0,0,0,0);
  const newWeek = DATA.vocab.filter(w=>w.firstSeen && w.firstSeen >= sevenAgo.getTime()).length;
  const actCard = card(`
    <div style="font-weight:600; margin-bottom:2px;">Hoạt động 14 ngày qua</div>
    <div style="font-size:12.5px; color:var(--ink-faint); margin-bottom:6px;">${n7>0 ? `7 ngày qua: <b>${n7}</b> lượt ôn · nhớ đúng <b>${pct(ok7,n7)}%</b> · <b>${newWeek}</b> từ mới` : 'Chưa có dữ liệu — từ lần ôn tới, app sẽ ghi lại số lượt ôn mỗi ngày ở đây.'}</div>
  `);
  const maxN = Math.max(1, ...days.map(x=>x.e.n));
  const chart = document.createElement('div');
  chart.className = 'forecast-chart';
  const bars = document.createElement('div');
  bars.className = 'forecast-bars';
  days.forEach(x=>{
    const col = document.createElement('div');
    col.className = 'forecast-col' + (x.key===todayKey() ? ' today' : '');
    col.title = `${weekdayLabelVi(x.date)} ${x.date.getDate()}/${x.date.getMonth()+1}: ${x.e.n} lượt ôn` + (x.e.n ? `, nhớ ${pct(x.e.ok,x.e.n)}%` : '');
    col.innerHTML = `
      <div class="forecast-count">${x.e.n>0 ? x.e.n : ''}</div>
      <div class="forecast-track"><div class="forecast-bar" style="height:${x.e.n>0 ? Math.max(4, Math.round(x.e.n/maxN*100)) : 0}%"></div></div>
      <div class="forecast-daylabel">${weekdayLabelVi(x.date)}<br>${x.date.getDate()}</div>
    `;
    bars.appendChild(col);
  });
  chart.appendChild(bars);
  actCard.appendChild(chart);

  // ---- 3. Chủ đề cần ôn thêm ----
  const tl = vocabTopicLevelTotals();
  const topicRows = DATA.vocabTopics
    .map(t=>({ t, c: tl.byTopic.get(t.id) }))
    .filter(r=>r.c && r.c.total >= 3)
    .sort((a,b)=> (pct(a.c.mature,a.c.total) - pct(b.c.mature,b.c.total)) || (b.c.total - a.c.total))
    .slice(0, 8);
  if(topicRows.length > 0){
    const tc = card(`<div style="font-weight:600; margin-bottom:2px;">Chủ đề cần ôn thêm</div>
      <div style="font-size:12.5px; color:var(--ink-faint); margin-bottom:8px;">Xếp theo tỉ lệ thuộc chắc thấp nhất (chủ đề từ 3 từ trở lên). Bấm để xem danh sách từ của chủ đề.</div>`);
    topicRows.forEach(({t, c})=>{
      const row = document.createElement('div');
      row.style.cssText = 'padding:10px 0; border-top:1px solid var(--line); cursor:pointer;';
      row.innerHTML = `
        <div style="display:flex; justify-content:space-between; gap:8px; margin-bottom:6px; font-size:13.5px;">
          <span style="font-weight:600;">${escapeHtml(vocabTopicNamePath(t.id).join(' › '))}</span>
          <span style="color:var(--ink-faint); white-space:nowrap;">${c.mature}/${c.total} chắc${c.leech>0 ? ' · 🩹' + c.leech : ''}</span>
        </div>
        ${levelBarHtml(c, 8)}
      `;
      row.onclick = ()=>{ vocabTopicFilter = t.id; vocabSearch = ''; setView('vocab'); };
      tc.appendChild(row);
    });
  }
  if(tl.none.total > 0 && DATA.vocabTopics.length > 0){
    card(`<div style="font-size:13px; color:var(--ink-faint);">${tl.none.total} từ chưa gán chủ đề nên không có trong bảng trên.</div>`);
  }

  // ---- 4. Từ hay quên nhất ----
  const hard = DATA.vocab.filter(w=>(w.lapses||0) > 0).sort((a,b)=>(b.lapses||0)-(a.lapses||0)).slice(0, 8);
  if(hard.length > 0){
    const hc = card(`<div style="font-weight:600; margin-bottom:6px;">Từ hay quên nhất</div>`);
    hard.forEach(w=>{
      const row = document.createElement('div');
      row.style.cssText = 'display:flex; align-items:baseline; gap:8px; padding:7px 0; border-top:1px solid var(--line); cursor:pointer;';
      row.innerHTML = `
        <span style="font-weight:600;">${escapeHtml(w.word)}${w.leech ? ' 🩹' : ''}</span>
        <span style="font-size:13px; color:var(--ink-faint); margin-left:auto; text-align:right;">${escapeHtml(w.meaning)}</span>
        <span style="font-size:12px; color:var(--coral); white-space:nowrap;">quên ${w.lapses} lần</span>
      `;
      row.onclick = ()=> speakWord(w.word);
      hc.appendChild(row);
    });
  }

  wrap.appendChild(main);
  return wrap;
}

/* ---------------- QUÉT TỪ TRONG ĐOẠN VĂN ---------------- */
// Dán 1 đoạn tiếng Anh → tách ra từng từ và CỤM TỪ / CỤM ĐỘNG TỪ (keen on, take in…),
// chia 2 bên: đã có / chưa có trong kho; tải danh sách từ chưa có ra file .docx.
const IRREGULAR_VERB_LINES = `be was were been am is are|have had has|do did done does|go went gone goes|get got gotten|make made|take took taken|come came|see saw seen|give gave given|know knew known|think thought|say said|tell told|find found|leave left|feel felt|keep kept|put|let|begin began begun|show showed shown|hear heard|run ran|bring brought|hold held|write wrote written|stand stood|sit sat|speak spoke spoken|lose lost|pay paid|meet met|set|lead led|read|grow grew grown|fall fell fallen|draw drew drawn|break broke broken|choose chose chosen|drive drove driven|eat ate eaten|fly flew flown|forget forgot forgotten|wear wore worn|win won|buy bought|catch caught|teach taught|sell sold|send sent|spend spent|build built|cut|hit|hurt|shut|throw threw thrown|ride rode ridden|rise rose risen|sing sang sung|swim swam swum|steal stole stolen|wake woke woken|sleep slept|sweep swept|lend lent|lay laid|hang hung|deal dealt|dig dug|feed fed|fight fought|forgive forgave forgiven|freeze froze frozen|hide hid hidden|shake shook shaken|shoot shot|slide slid|spin spun|split|spread|swing swung|tear tore torn|understand understood|withdraw withdrew withdrawn|bite bit bitten|blow blew blown|burn burnt|become became|mean meant|light lit|quit|bet|bend bent|bleed bled|breed bred|cast|cost|creep crept|kneel knelt|lean leant|leap leapt|seek sought|shine shone|sink sank sunk|smell smelt|spill spilt|swear swore sworn|wind wound`;
const IRREGULAR_VERB_MAP = (()=>{
  const m = {};
  IRREGULAR_VERB_LINES.split('|').forEach(line=>{ const p = line.trim().split(/\s+/); m[p[0]] = p.slice(1); });
  return m;
})();
// Các dạng của 1 từ (động từ): gốc, -s, -ed, -ing, bất quy tắc. Dùng để nhận ra "took in" = "take in".
function verbForms(w){
  const out = new Set([w]);
  (IRREGULAR_VERB_MAP[w] || []).forEach(f=>out.add(f));
  if(/(s|x|z|ch|sh)$/.test(w)) out.add(w + 'es');
  else if(/[^aeiou]y$/.test(w)) out.add(w.slice(0,-1) + 'ies');
  else out.add(w + 's');
  if(/e$/.test(w)) out.add(w + 'd');
  else if(/[^aeiou]y$/.test(w)) out.add(w.slice(0,-1) + 'ied');
  else out.add(w + 'ed');
  if(/ie$/.test(w)) out.add(w.slice(0,-2) + 'ying');
  else if(/[^e]e$/.test(w)) out.add(w.slice(0,-1) + 'ing');
  else out.add(w + 'ing');
  if(/^[^aeiou]*[aeiou][^aeiouwxy]$/.test(w) && w.length <= 5){ out.add(w + w.slice(-1) + 'ed'); out.add(w + w.slice(-1) + 'ing'); }
  return out;
}

const BUILTIN_PHRASES = (`account for|add up|ask out|back up|blow up|break down|break in|break out|break up|bring about|bring back|bring down|bring forward|bring out|bring up|build up|burn down|call back|call for|call off|call on|call out|calm down|carry on|carry out|catch up|catch up with|catch on|check in|check out|cheer up|clean up|clear up|close down|come across|come along|come back|come down|come from|come in|come off|come on|come out|come over|come up|come up with|count on|cut back|cut down|cut off|cut out|cut up|deal with|dress up|drop by|drop in|drop off|drop out|eat out|end up|fall apart|fall behind|fall down|fall for|fall out|figure out|fill in|fill out|fill up|find out|get along|get along with|get around|get away|get back|get by|get down|get in|get into|get off|get on|get out|get over|get through|get together|get up|give away|give back|give in|give out|give up|go after|go ahead|go away|go back|go by|go down|go for|go in|go off|go on|go out|go over|go through|go up|go with|grow up|hand in|hand out|hang on|hang out|hang up|hold back|hold on|hold up|hurry up|join in|keep away|keep on|keep out|keep up|keep up with|knock down|knock out|lay off|leave out|let down|let in|let out|light up|line up|live on|live up to|log in|log out|look after|look around|look at|look back|look down on|look for|look forward to|look into|look out|look over|look up|look up to|make out|make up|mix up|move in|move on|move out|narrow down|opt for|pass away|pass on|pass out|pay back|pay off|pick out|pick up|point out|put away|put back|put down|put forward|put off|put on|put out|put together|put up|put up with|run away|run into|run out|run out of|run over|set aside|set off|set out|set up|settle down|show off|show up|shut down|shut up|sign in|sign up|sit down|slow down|speak up|stand by|stand for|stand out|stand up|stand up for|start over|step down|stick to|switch off|switch on|take after|take apart|take away|take back|take down|take in|take off|take on|take out|take over|take part in|take up|talk over|tear down|tell off|think over|think up|throw away|throw out|throw up|tidy up|try on|try out|turn around|turn away|turn back|turn down|turn into|turn off|turn on|turn out|turn over|turn up|use up|wake up|warm up|wash up|watch out|wear out|work out|write down|write off|write up|depend on|rely on|insist on|agree with|apologize for|believe in|belong to|consist of|differ from|focus on|hope for|laugh at|listen to|object to|participate in|protect from|result in|search for|succeed in|suffer from|talk about|think about|wait for|worry about|benefit from|contribute to|concentrate on|cope with|refer to|reply to|respond to|specialize in|subscribe to|keen on|fond of|interested in|good at|bad at|afraid of|proud of|jealous of|tired of|fed up with|capable of|aware of|famous for|responsible for|known for|similar to|different from|married to|angry with|annoyed at|worried about|excited about|crazy about|serious about|sorry for|thankful for|ashamed of|short of|full of|free from|used to|accustomed to|addicted to|committed to|dedicated to|devoted to|in charge of|in favour of|in favor of|in terms of|in spite of|in addition to|in order to|on behalf of|on account of|on purpose|by accident|by mistake|as well as|as long as|as soon as|as far as|so as to|according to|because of|due to|thanks to|instead of|apart from|regardless of|owing to|in fact|in case|at least|at last|at once|at first|at all|at the moment|by far|for example|for instance|in general|in particular|in the end|in the long run|in the meantime|on the other hand|on the whole|once in a while|all of a sudden|as a result|as a matter of fact|to a large extent|a lot of|a number of|a great deal of|plenty of|lots of|kind of|sort of|take care of|take place|take advantage of|take account of|pay attention to|make sense|make sure|make use of|make a decision|make progress|keep in mind|keep track of|get rid of|get used to|have a look|have fun|catch sight of|lose touch with|come to an end|take it easy`).split('|');

const PASSAGE_STOPWORDS = new Set(('a an the and or but nor so if then than that this these those it its he him his she her hers they them their theirs we us our ours you your yours i me my mine is am are was were be been being has have had having do does did not no yes to of in on at by for with from as into onto who whom whose which what when where why how will would shall should can could may might must there here just very too also some any each every much many more most other such own same only both all').split(' '));
const PASSAGE_PRONOUN_GAP = new Set(['it','them','him','her','me','us','you','this','that','one','someone','something','somebody']);

// Làm sạch cụm từ trong kho (bỏ sb/sth, ngoặc…) để so với cụm trong đoạn văn.
function cleanKhoPhrase(w){
  return String(w||'').toLowerCase().replace(/\(.*?\)/g,' ').replace(/\b(sb|sth|someone|something|somebody|one's|oneself)\b/g,' ')
    .replace(/[^a-z'\- ]/g,' ').replace(/\s+/g,' ').trim();
}

function tokenizePassage(text){
  const toks = [];
  const re = /[A-Za-z]+(?:['’\-][A-Za-z]+)*/g;
  let m;
  while((m = re.exec(text))){
    const raw = m[0], start = m.index;
    const prefix = text.slice(Math.max(0, start-60), start);
    const sentStart = start === 0 || /(^|[.!?:;]|\n)\s*["“'‘(\[]*$/.test(prefix);
    let w = raw.toLowerCase().replace(/’/g, "'");
    if(/n't$/.test(w)) w = w === "can't" ? 'can' : (w === "won't" ? 'will' : (w === "shan't" ? 'shall' : w.slice(0,-3)));
    else w = w.replace(/'(s|ll|re|ve|d|m)$/, '');
    if(w.length < 2) continue;
    toks.push({ w, raw, start, end: start + raw.length, sentStart, cap: /^[A-Z]/.test(raw) });
  }
  return toks;
}

function matchPhraseRest(toks, i, rest, text){
  const broken = (a, b)=> /[.,;:!?()\n]/.test(text.slice(toks[a].end, toks[b].start));
  let j = i + 1;
  const idx = [i];
  // Cụm tách được: "took it in" — cho phép chen 1 đại từ (it/them/him…) sau động từ.
  if(j < toks.length && toks[j].w !== rest[0] && PASSAGE_PRONOUN_GAP.has(toks[j].w) && !broken(i, j)){ idx.push(j); j++; }
  for(const r of rest){
    if(j >= toks.length || toks[j].w !== r || broken(idx[idx.length-1], j)) return null;
    idx.push(j); j++;
  }
  return { idx, len: idx.length };
}

// Phân tích đoạn văn. khoWords: mảng chữ của các từ đã có trong kho.
function analyzePassage(text, opts, khoWords){
  opts = opts || {};
  const toks = tokenizePassage(text);
  const khoSingles = new Set(), khoPhrases = new Set(), khoForms = new Set();
  (khoWords || []).forEach(raw=>{
    const c = cleanKhoPhrase(raw);
    if(!c) return;
    if(c.indexOf(' ') >= 0) khoPhrases.add(c);
    else { khoSingles.add(c); if(opts.merge) verbForms(c).forEach(f=>khoForms.add(f)); }
  });

  // 1. Cụm từ: danh sách có sẵn + các cụm nhiều từ trong kho của bạn.
  const phraseSet = new Set(BUILTIN_PHRASES);
  khoPhrases.forEach(p=>phraseSet.add(p));
  const index = new Map();
  phraseSet.forEach(p=>{
    const parts = p.split(' ');
    if(parts.length < 2) return;
    verbForms(parts[0]).forEach(f=>{
      let arr = index.get(f); if(!arr){ arr = []; index.set(f, arr); }
      arr.push({ p, rest: parts.slice(1) });
    });
  });
  const used = new Array(toks.length).fill(false);
  const items = new Map();
  const add = (key, text, isPhrase, inKho, pos)=>{
    const it = items.get(key);
    if(it) it.count++;
    else items.set(key, { key, text, count:1, isPhrase, inKho, pos });
  };
  for(let i=0; i<toks.length; i++){
    if(used[i]) continue;
    const cands = index.get(toks[i].w);
    if(!cands) continue;
    let best = null;
    for(const c of cands){
      const m = matchPhraseRest(toks, i, c.rest, text);
      if(m && (!best || m.len > best.len)) best = { idx:m.idx, len:m.len, p:c.p };
    }
    if(best){
      best.idx.forEach(k=>{ used[k] = true; });
      add('p:' + best.p, best.p, true, khoPhrases.has(best.p), i);
    }
  }

  // 2. Từ đơn còn lại (không nằm trong cụm đã nhận ra).
  const occ = new Map();
  toks.forEach((t, i)=>{ if(!used[i]){ let o = occ.get(t.w); if(!o){ o = []; occ.set(t.w, o); } o.push(t); } });
  toks.forEach((t, i)=>{
    if(used[i]) return;
    if(opts.hideBasic && PASSAGE_STOPWORDS.has(t.w)) return;
    if(opts.skipNames){
      const o = occ.get(t.w);
      if(o.every(x=>x.cap) && o.some(x=>!x.sentStart)) return; // luôn viết hoa & có lúc giữa câu → tên riêng
    }
    const inKho = khoSingles.has(t.w) || (opts.merge && khoForms.has(t.w));
    add('w:' + t.w, t.w, false, inKho, i);
  });
  return Array.from(items.values()).sort((a,b)=>a.pos - b.pos);
}

// Tạo file .docx tối giản (mỗi dòng 1 đoạn) bằng JSZip đã có sẵn trong app.
async function downloadDocxLines(filename, lines){
  if(typeof JSZip === 'undefined'){
    downloadTextFile(filename.replace(/\.docx$/i, '.txt'), lines.join('\r\n'), 'text/plain;charset=utf-8');
    toast('Không tải được công cụ tạo .docx — đã tải file .txt thay thế');
    return;
  }
  const esc = (t)=> String(t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const paras = lines.map(l=>'<w:p><w:r><w:t xml:space="preserve">' + esc(l) + '</w:t></w:r></w:p>').join('');
  const zip = new JSZip();
  zip.file('[Content_Types].xml', head + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', head + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + paras + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>');
  const blob = await zip.generateAsync({ type:'blob', mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  setTimeout(()=>{ a.remove(); URL.revokeObjectURL(url); }, 1500);
}

let vocabTextInput = '';
let vocabTextOpts = { hideBasic:true, skipNames:true, merge:false };
let vocabTextItems = null;

function renderVocabText(){
  const wrap = document.createElement('div');
  wrap.style.display = 'contents';

  const header = document.createElement('header');
  header.className = 'topbar';
  header.innerHTML = `<h1 class="display">Quét từ trong đoạn văn</h1>`;
  wrap.appendChild(header);

  const main = document.createElement('main');
  const back = document.createElement('button');
  back.className = 'back-link'; back.textContent = '← Quay lại';
  back.onclick = ()=> setView('vocab');
  main.appendChild(back);

  const intro = document.createElement('p');
  intro.style.cssText = 'margin:0 16px 10px; font-size:13px; color:var(--ink-faint);';
  intro.textContent = 'Dán một đoạn tiếng Anh (bài đọc, đề thi, bài báo). App tách ra từng từ và cụm từ / cụm động từ (keen on, take in…), chia thành "chưa có" và "đã có" trong kho.';
  main.appendChild(intro);

  const ta = document.createElement('textarea');
  ta.rows = 8;
  ta.placeholder = 'Dán đoạn văn tiếng Anh vào đây…';
  ta.value = vocabTextInput;
  ta.style.cssText = 'display:block; width:calc(100% - 32px); margin:0 16px 10px; box-sizing:border-box; padding:12px; border:1px solid var(--line); border-radius:12px; background:var(--bg-elev); color:var(--ink); font:inherit; resize:vertical;';
  ta.oninput = ()=>{ vocabTextInput = ta.value; };
  main.appendChild(ta);

  const optBox = document.createElement('div');
  optBox.style.cssText = 'margin:0 16px 12px; display:flex; flex-direction:column; gap:6px; font-size:13.5px;';
  const mkOpt = (key, label)=>{
    const l = document.createElement('label');
    l.style.cssText = 'display:flex; gap:8px; align-items:center; cursor:pointer;';
    const cb = document.createElement('input');
    cb.type = 'checkbox'; cb.checked = !!vocabTextOpts[key];
    cb.onchange = ()=>{ vocabTextOpts[key] = cb.checked; };
    l.appendChild(cb);
    l.appendChild(document.createTextNode(label));
    optBox.appendChild(l);
  };
  mkOpt('hideBasic', 'Ẩn từ cơ bản (a, the, is, I, and, to…)');
  mkOpt('skipNames', 'Bỏ qua tên riêng (từ viết hoa giữa câu)');
  mkOpt('merge', 'Coi dạng biến đổi là đã có nếu kho có từ gốc (went, goes, going ← go)');
  main.appendChild(optBox);

  const runBtn = document.createElement('button');
  runBtn.className = 'reveal-btn';
  runBtn.textContent = '🔍 Phân tích đoạn văn';
  runBtn.onclick = ()=>{
    if(!vocabTextInput.trim()){ toast('Hãy dán đoạn văn vào trước'); return; }
    vocabTextItems = analyzePassage(vocabTextInput, vocabTextOpts, DATA.vocab.map(w=>w.word));
    render();
  };
  main.appendChild(runBtn);

  if(vocabTextItems){
    const missing = vocabTextItems.filter(x=>!x.inKho);
    const have = vocabTextItems.filter(x=>x.inKho);
    const sum = document.createElement('div');
    sum.style.cssText = 'margin:0 16px 10px; font-size:13.5px;';
    sum.innerHTML = `Tìm thấy <b>${vocabTextItems.length}</b> từ/cụm: <b style="color:var(--coral);">${missing.length}</b> chưa có · <b style="color:var(--teal);">${have.length}</b> đã có trong kho`;
    main.appendChild(sum);

    const grid = document.createElement('div');
    grid.style.cssText = 'display:grid; grid-template-columns:1fr 1fr; gap:10px; margin:0 16px 14px;';
    const col = (title, color, list, removable)=>{
      const box = document.createElement('div');
      box.style.cssText = 'background:var(--bg-elev); border:1px solid var(--line); border-radius:12px; padding:10px 12px; min-width:0;';
      box.innerHTML = `<div style="font-weight:600; color:${color}; margin-bottom:6px; font-size:13.5px;">${title} (${list.length})</div>`;
      const scroll = document.createElement('div');
      scroll.style.cssText = 'max-height:380px; overflow-y:auto;';
      if(list.length === 0){
        const e = document.createElement('div');
        e.style.cssText = 'font-size:12.5px; color:var(--ink-faint);'; e.textContent = '— không có —';
        scroll.appendChild(e);
      }
      list.forEach(it=>{
        const row = document.createElement('div');
        row.style.cssText = 'display:flex; align-items:baseline; gap:6px; padding:4px 0; border-top:1px solid var(--line); font-size:13.5px;';
        row.innerHTML = `<span style="flex:1; min-width:0; word-break:break-word;">${escapeHtml(it.text)}${it.isPhrase ? ' <span style="font-size:10.5px; color:var(--ink-faint); border:1px solid var(--line); border-radius:6px; padding:0 4px;">cụm</span>' : ''}</span>${it.count>1 ? `<span style="font-size:11.5px; color:var(--ink-faint);">×${it.count}</span>` : ''}`;
        if(removable){
          const x = document.createElement('button');
          x.type = 'button'; x.textContent = '✕'; x.title = 'Bỏ khỏi danh sách';
          x.style.cssText = 'background:none; border:none; color:var(--ink-faint); cursor:pointer; padding:0 2px; font-size:12px;';
          x.onclick = ()=>{ vocabTextItems = vocabTextItems.filter(y=>y.key !== it.key); render(); };
          row.appendChild(x);
        }
        scroll.appendChild(row);
      });
      box.appendChild(scroll);
      return box;
    };
    grid.appendChild(col('Chưa có', 'var(--coral)', missing, true));
    grid.appendChild(col('Đã có', 'var(--teal)', have, false));
    main.appendChild(grid);

    const dl = document.createElement('button');
    dl.className = 'reveal-btn';
    dl.disabled = missing.length === 0;
    dl.textContent = '⬇️ Tải danh sách từ chưa có (.docx)';
    dl.onclick = ()=>{
      downloadDocxLines('tu-chua-co-' + todayKey() + '.docx', missing.map(x=>x.text));
      toast('Đã tạo file ' + missing.length + ' từ/cụm');
    };
    main.appendChild(dl);

    if(missing.length > 0){
      const send = document.createElement('button');
      send.className = 'reveal-btn';
      send.style.cssText = 'background:var(--bg-elev); color:var(--ink); box-shadow:none; border:1px solid var(--line);';
      send.textContent = '➡️ Chuyển sang Thêm nhiều từ (tra nghĩa tự động)';
      send.onclick = ()=>{
        const list = missing.map(x=>x.text);
        vocabBulkText = list.slice(0, 60).join('\n');
        vocabBulkRows = []; vocabBulkBusy = false; vocabBulkQuick = false; vocabBulkRemaining = '';
        if(list.length > 60) toast('Chỉ chuyển 60 từ đầu — thêm tiếp lượt sau');
        setView('vocab-bulk');
      };
      main.appendChild(send);
    }
  }

  wrap.appendChild(main);
  return wrap;
}

/* ---------------- LỘ TRÌNH HỌC (kiểu Duolingo) ---------------- */
// Mỗi chủ đề từ vựng là 1 "chặng"; từ của chủ đề được chia thành các BÀI HỌC nhỏ
// (~LESSON_SIZE từ, theo thứ tự thêm vào). Bài sau mở khoá khi xong bài trước.
// Huy hiệu ★ của bài lấy thẳng từ lịch ôn ngắt quãng nên tự cập nhật theo việc ôn:
//   ★ = mọi từ trong bài đã học · ★★ = mọi từ đã sang lịch theo ngày (≥1 ngày)
//   ★★★ = mọi từ nhớ được ≥7 ngày.
const LESSON_SIZE = 8;
function vocabSeen(w){ return w.lastReview !== undefined || (w.reps||0) > 0; }
function lessonStars(words){
  if(!words.length || !words.every(vocabSeen)) return 0;
  if(words.every(w=>(w.interval||0) >= 7)) return 3;
  if(words.every(w=>(w.interval||0) >= 1)) return 2;
  return 1;
}
function makeLearningUnit(id, name, words){
  const chunks = [];
  for(let i=0; i<words.length; i+=LESSON_SIZE) chunks.push(words.slice(i, i+LESSON_SIZE));
  // Đoạn dư quá ngắn (<4 từ) thì gộp vào bài trước cho đỡ cụt.
  if(chunks.length > 1 && chunks[chunks.length-1].length < 4){ const last = chunks.pop(); chunks[chunks.length-1] = chunks[chunks.length-1].concat(last); }
  const lessons = chunks.map((ws, idx)=>({ idx, words: ws, stars: lessonStars(ws) }));
  return { id, name, words, lessons,
    done: lessons.filter(l=>l.stars >= 1).length,
    stars: lessons.reduce((a,l)=>a + l.stars, 0) };
}
function buildLearningPath(){
  const topicIds = new Set(DATA.vocabTopics.map(t=>t.id));
  const byTopic = new Map();
  DATA.vocab.forEach(w=>{
    if(!String(w.meaning||'').trim()) return; // từ chưa có nghĩa thì chưa học được
    const k = (w.topicId && topicIds.has(w.topicId)) ? w.topicId : '';
    let a = byTopic.get(k); if(!a){ a = []; byTopic.set(k, a); }
    a.push(w);
  });
  const units = [];
  const visited = new Set();
  const walk = (parentId)=>{
    childVocabTopics(parentId).forEach(t=>{
      if(visited.has(t.id)) return;
      visited.add(t.id);
      const words = byTopic.get(t.id);
      if(words && words.length) units.push(makeLearningUnit(t.id, vocabTopicNamePath(t.id).join(' › '), words));
      walk(t.id);
    });
  };
  walk(null);
  const none = byTopic.get('');
  if(none && none.length) units.push(makeLearningUnit('', 'Từ chưa phân chủ đề', none));
  return units;
}
// Bài tiếp theo của 1 chặng = bài đầu tiên chưa có ★ (bài sau chỉ mở khi bài trước có ★).
function nextLessonIdx(unit){
  const i = unit.lessons.findIndex(l=>l.stars === 0);
  return i;
}
function pathContinueTarget(units){
  const last = DATA.progress && DATA.progress.pathLast;
  const order = last !== undefined ? units.filter(u=>u.id === last).concat(units.filter(u=>u.id !== last)) : units;
  for(const u of order){ const i = nextLessonIdx(u); if(i >= 0) return { unit:u, idx:i }; }
  return null;
}

let pathOpenUnit = null;
let lessonState = null;

function shuffleArr(a){ const r = a.slice(); for(let i=r.length-1;i>0;i--){ const j = Math.floor(Math.random()*(i+1)); [r[i], r[j]] = [r[j], r[i]]; } return r; }

function buildLessonQueue(words){
  const q = [];
  shuffleArr(words).forEach(w=>q.push({ type:'meaning', wid:w.id, tries:0 }));
  shuffleArr(words).forEach(w=>q.push({ type:'word', wid:w.id, tries:0 }));
  shuffleArr(words).slice(0, Math.min(4, words.length)).forEach(w=>q.push({ type:'type', wid:w.id, tries:0 }));
  return q;
}

function startLesson(unitId, idx){
  const unit = buildLearningPath().find(u=>u.id === unitId);
  if(!unit || !unit.lessons[idx]) return;
  const words = unit.lessons[idx].words;
  const newOnes = words.filter(w=>!vocabSeen(w));
  lessonState = {
    unitId, idx, unitName: unit.name, words,
    byId: new Map(words.map(w=>[w.id, w])),
    newIds: new Set(newOnes.map(w=>w.id)),
    intro: newOnes, introIdx: 0,
    phase: newOnes.length ? 'intro' : 'ex',
    queue: buildLessonQueue(words), qi: 0,
    correct: 0, mistakes: 0, wordMiss: new Map(), answered: null,
    xp: 0, acc: 100, starsNow: 0
  };
  setView('vocab-lesson');
}

function lessonDistractors(w, field, n){
  const st = lessonState;
  const seen = new Set([normalizeForCompare(w[field])]);
  const out = [];
  const draw = (pool, tries)=>{
    if(!pool.length) return;
    for(let t=0; t<tries && out.length<n; t++){
      const x = pool[Math.floor(Math.random()*pool.length)];
      if(!x || x.id === w.id) continue;
      const txt = String(x[field]||'').trim();
      if(!txt) continue;
      const k = normalizeForCompare(txt);
      if(seen.has(k)) continue;
      seen.add(k); out.push(txt);
    }
  };
  draw(st.words, 30);
  if(out.length < n) draw(DATA.vocab, 150);
  return out;
}

function lessonAnswer(ok, given){
  const st = lessonState, ex = st.queue[st.qi];
  st.answered = { ok, given };
  if(ok) st.correct += 1;
  else {
    st.mistakes += 1;
    st.wordMiss.set(ex.wid, (st.wordMiss.get(ex.wid)||0) + 1);
    if(ex.tries < 2) st.queue.push({ type:ex.type, wid:ex.wid, tries:ex.tries + 1 }); // làm sai thì gặp lại cuối bài
  }
  const w = st.byId.get(ex.wid);
  if(w && DATA.settings.autoSpeakVocab) speakWord(w.word);
  render();
}
function lessonNext(){ lessonState.qi += 1; lessonState.answered = null; render(); }

function finishLesson(){
  const st = lessonState;
  if(!st || st.phase === 'done') return;
  st.phase = 'done';
  const now = Date.now();
  // Chỉ TỪ MỚI (chưa học lần nào) được tính vào lịch ôn: không sai → như bấm "Nhớ", có sai → "Khó".
  st.words.forEach(w=>{
    if(!st.newIds.has(w.id)) return;
    const q = (st.wordMiss.get(w.id)||0) === 0 ? 2 : 1;
    if(!w.firstSeen) w.firstSeen = now;
    gradeVocab(w, q);
    recordXpAndStreak(q);
    recordVocabLog(q, true);
  });
  const attempts = st.correct + st.mistakes;
  st.acc = attempts ? Math.round(st.correct / attempts * 100) : 100;
  st.xp = 10 + st.correct;
  normalizeProgress();
  DATA.progress.xp += st.xp;
  DATA.progress.pathLast = st.unitId;
  const goal = vocabGoal();
  if(goal > 0 && vocabReviewedToday() >= goal && markVocabGoalHit()) toast('🎯 Đạt mục tiêu hôm nay! (' + goal + ' từ)');
  st.starsNow = lessonStars(st.words);
  saveData();
}

function lessonExit(){
  const st = lessonState;
  const untouched = !st || st.phase === 'done' || (st.phase === 'intro' && st.introIdx === 0) || (st.phase === 'ex' && st.qi === 0 && !st.answered);
  if(untouched || confirm('Thoát bài học? Tiến độ của bài này sẽ không được lưu.')){
    lessonState = null;
    setView('vocab-path');
  }
}

function renderVocabPath(){
  const wrap = document.createElement('div');
  wrap.style.display = 'contents';
  const header = document.createElement('header');
  header.className = 'topbar';
  header.innerHTML = '<h1 class="display">Lộ trình học</h1>';
  wrap.appendChild(header);

  const main = document.createElement('main');
  const back = document.createElement('button');
  back.className = 'back-link'; back.textContent = '← Quay lại';
  back.onclick = ()=> setView('vocab');
  main.appendChild(back);

  const units = buildLearningPath();
  if(units.length === 0){
    main.appendChild(emptyState('🗺️', 'Chưa có từ vựng (có nghĩa) để lập lộ trình. Hãy thêm từ và gán chủ đề nhé.'));
    wrap.appendChild(main);
    return wrap;
  }

  const totalLessons = units.reduce((a,u)=>a + u.lessons.length, 0);
  const doneLessons = units.reduce((a,u)=>a + u.done, 0);
  const starsTotal = units.reduce((a,u)=>a + u.stars, 0);
  const sum = document.createElement('div');
  sum.style.cssText = 'margin:0 16px 12px; padding:14px 16px; background:var(--bg-elev); border:1px solid var(--line); border-radius:14px;';
  sum.innerHTML =
    '<div style="display:flex; justify-content:space-between; margin-bottom:8px;"><span style="font-weight:600;">Tiến độ lộ trình</span>' +
    '<span style="font-size:13px; color:var(--ink-faint);">' + doneLessons + '/' + totalLessons + ' bài · ★ ' + starsTotal + '/' + (totalLessons*3) + '</span></div>' +
    '<div style="height:10px; border-radius:6px; background:var(--line); overflow:hidden;"><div style="height:100%; width:' + Math.round(doneLessons/totalLessons*100) + '%; background:var(--teal);"></div></div>';
  main.appendChild(sum);

  const target = pathContinueTarget(units);
  if(pathOpenUnit === null) pathOpenUnit = target ? target.unit.id : units[0].id;
  if(target){
    const cont = document.createElement('button');
    cont.className = 'reveal-btn';
    cont.textContent = '▶ Tiếp tục: ' + target.unit.name + ' · Bài ' + (target.idx + 1);
    cont.onclick = ()=> startLesson(target.unit.id, target.idx);
    main.appendChild(cont);
  } else {
    const all = document.createElement('div');
    all.style.cssText = 'margin:0 16px 14px; text-align:center; font-weight:600;';
    all.textContent = '🎉 Bạn đã hoàn thành mọi bài học! Hãy ôn đều để lên thêm ★.';
    main.appendChild(all);
  }

  const offsets = [0, 34, 54, 34, 0, -34, -54, -34];
  units.forEach(u=>{
    const open = pathOpenUnit === u.id;
    const card = document.createElement('div');
    card.style.cssText = 'margin:0 16px 12px; padding:12px 16px; background:var(--bg-elev); border:1px solid var(--line); border-radius:14px;';
    const head = document.createElement('div');
    head.style.cssText = 'cursor:pointer;';
    head.innerHTML =
      '<div style="display:flex; justify-content:space-between; gap:8px; align-items:baseline;">' +
        '<span style="font-weight:600;">' + (open ? '▾ ' : '▸ ') + escapeHtml(u.name) + '</span>' +
        '<span style="font-size:12.5px; color:var(--ink-faint); white-space:nowrap;">' + u.done + '/' + u.lessons.length + ' bài · ★ ' + u.stars + '/' + (u.lessons.length*3) + '</span>' +
      '</div>' +
      '<div style="height:6px; border-radius:4px; background:var(--line); overflow:hidden; margin-top:8px;"><div style="height:100%; width:' + Math.round(u.done/u.lessons.length*100) + '%; background:var(--teal);"></div></div>';
    head.onclick = ()=>{ pathOpenUnit = open ? '__none__' : u.id; render(); };
    card.appendChild(head);

    if(open){
      const trail = document.createElement('div');
      trail.style.cssText = 'display:flex; flex-direction:column; align-items:center; padding:12px 0 4px; overflow:hidden;';
      u.lessons.forEach((l, k)=>{
        const unlocked = k === 0 || u.lessons[k-1].stars >= 1;
        const item = document.createElement('div');
        item.style.cssText = 'display:flex; flex-direction:column; align-items:center; margin:8px 0; transform:translateX(' + offsets[k % offsets.length] + 'px);';
        const circle = document.createElement('button');
        circle.type = 'button';
        const bg = !unlocked ? 'var(--line)' : (l.stars > 0 ? 'var(--teal)' : 'var(--coral)');
        circle.style.cssText = 'width:60px; height:60px; border-radius:50%; border:none; color:#fff; font-size:24px; cursor:pointer; background:' + bg + '; box-shadow:0 5px 0 rgba(0,0,0,.22);';
        circle.textContent = !unlocked ? '🔒' : (l.stars > 0 ? '★' : '▶');
        circle.onclick = ()=>{
          if(!unlocked){ toast('Hoàn thành bài trước để mở khoá bài này'); return; }
          startLesson(u.id, k);
        };
        item.appendChild(circle);
        const lab = document.createElement('div');
        lab.style.cssText = 'font-size:12px; margin-top:8px; color:var(--ink-faint); text-align:center;';
        lab.innerHTML = 'Bài ' + (k+1) + ' · ' + l.words.length + ' từ' + (unlocked && l.stars > 0 ? '<br><span style="color:#e0b050; letter-spacing:2px;">' + '★'.repeat(l.stars) + '☆'.repeat(3 - l.stars) + '</span>' : '');
        item.appendChild(lab);
        trail.appendChild(item);
      });
      card.appendChild(trail);
    }
    main.appendChild(card);
  });

  wrap.appendChild(main);
  return wrap;
}

function renderVocabLesson(){
  if(!lessonState){ VIEW = 'vocab-path'; return renderVocabPath(); }
  const st = lessonState;
  const wrap = document.createElement('div');
  wrap.className = 'review-wrap';

  // ---- thanh trên: thoát + tiến độ ----
  const totalSteps = st.intro.length + st.queue.length;
  const doneSteps = st.phase === 'intro' ? st.introIdx : (st.phase === 'ex' ? st.intro.length + st.qi : totalSteps);
  const top = document.createElement('div');
  top.style.cssText = 'display:flex; align-items:center; gap:12px; padding:14px 16px;';
  top.innerHTML =
    '<button type="button" class="review-icon-btn review-back" aria-label="Thoát">✕</button>' +
    '<div style="flex:1; height:12px; border-radius:8px; background:var(--line); overflow:hidden;"><div style="height:100%; width:' + Math.round(doneSteps / Math.max(1, totalSteps) * 100) + '%; background:var(--teal); transition:width .3s;"></div></div>';
  top.querySelector('button').onclick = lessonExit;
  wrap.appendChild(top);

  const body = document.createElement('div');
  body.style.cssText = 'padding:0 16px 24px; display:flex; flex-direction:column; gap:14px;';
  wrap.appendChild(body);

  const bigCard = (inner)=>{
    const d = document.createElement('div');
    d.style.cssText = 'background:var(--bg-elev); border:1px solid var(--line); border-radius:16px; padding:22px 18px; text-align:center;';
    d.innerHTML = inner;
    body.appendChild(d);
    return d;
  };
  const primary = (text, fn)=>{
    const b = document.createElement('button');
    b.className = 'reveal-btn'; b.textContent = text; b.onclick = fn;
    b.style.margin = '0';
    body.appendChild(b);
    return b;
  };

  // ---- 1. Giới thiệu từ mới ----
  if(st.phase === 'intro'){
    const w = st.intro[st.introIdx];
    const sub = [w.ipa, w.pos].filter(Boolean).join('  ·  ');
    const c = bigCard(
      '<div style="font-size:12.5px; color:var(--ink-faint); margin-bottom:10px;">🆕 Từ mới ' + (st.introIdx+1) + '/' + st.intro.length + '</div>' +
      '<div style="font-size:30px; font-weight:700;">' + escapeHtml(w.word) + '</div>' +
      (sub ? '<div style="color:var(--ink-faint); margin-top:4px;">' + escapeHtml(sub) + '</div>' : '') +
      '<button type="button" class="chip" style="margin:12px auto 0;">🔊 Nghe</button>' +
      '<hr class="answer-divider">' +
      '<div style="font-size:18px;">' + escapeHtml(w.meaning) + '</div>' +
      (w.meaningEn ? '<div style="margin-top:8px; font-size:13.5px; color:var(--ink-faint);">🇬🇧 ' + escapeHtml(w.meaningEn) + '</div>' : '') +
      (w.example ? '<div style="margin-top:10px; font-size:13.5px; font-style:italic; color:var(--ink-faint);">' + escapeHtml(w.example) + '</div>' : '') +
      (w.mnemonic ? '<div style="margin-top:10px; font-size:13px;">💡 ' + escapeHtml(w.mnemonic) + '</div>' : '')
    );
    c.querySelector('button').onclick = ()=> speakWord(w.word);
    if(DATA.settings.autoSpeakVocab && lastLessonSpoken !== st.introIdx + ':' + w.id){ lastLessonSpoken = st.introIdx + ':' + w.id; speakWord(w.word); }
    primary('Tiếp tục', ()=>{
      st.introIdx += 1;
      if(st.introIdx >= st.intro.length) st.phase = 'ex';
      render();
    });
    return wrap;
  }

  // ---- 3. Hoàn thành ----
  if(st.phase === 'ex' && st.qi >= st.queue.length){ finishLesson(); }
  if(st.phase === 'done'){
    const stars = '★'.repeat(st.starsNow) + '☆'.repeat(3 - st.starsNow);
    bigCard(
      '<div style="font-size:48px;">🎉</div>' +
      '<h2 class="display" style="margin:8px 0;">Hoàn thành Bài ' + (st.idx+1) + '!</h2>' +
      '<div style="color:var(--ink-faint); margin-bottom:12px;">' + escapeHtml(st.unitName) + '</div>' +
      '<div style="display:flex; justify-content:center; gap:22px; margin:10px 0;">' +
        '<div><div style="font-size:20px; font-weight:700;">+' + st.xp + '</div><div style="font-size:12px; color:var(--ink-faint);">XP</div></div>' +
        '<div><div style="font-size:20px; font-weight:700;">' + st.acc + '%</div><div style="font-size:12px; color:var(--ink-faint);">chính xác</div></div>' +
        '<div><div style="font-size:20px; font-weight:700;">' + st.newIds.size + '</div><div style="font-size:12px; color:var(--ink-faint);">từ mới</div></div>' +
      '</div>' +
      '<div style="font-size:22px; color:#e0b050; letter-spacing:4px; margin-top:6px;">' + stars + '</div>' +
      '<div style="font-size:12.5px; color:var(--ink-faint); margin-top:8px;">Ôn lại các từ này đúng lịch để lên ★★ và ★★★.</div>'
    );
    const unitNow = buildLearningPath().find(u=>u.id === st.unitId);
    if(unitNow && unitNow.lessons[st.idx + 1]){
      primary('Bài tiếp theo →', ()=> startLesson(st.unitId, st.idx + 1));
    }
    const backBtn = primary('Về lộ trình', ()=>{ lessonState = null; setView('vocab-path'); });
    if(unitNow && unitNow.lessons[st.idx + 1]){ backBtn.style.cssText = 'margin:0; background:var(--bg-elev); color:var(--ink); box-shadow:none; border:1px solid var(--line);'; }
    return wrap;
  }

  // ---- 2. Bài tập ----
  const ex = st.queue[st.qi];
  const w = st.byId.get(ex.wid);
  if(ex.type !== 'type' && !ex.choices){
    const field = ex.type === 'meaning' ? 'meaning' : 'word';
    const dis = lessonDistractors(w, field, 3);
    if(dis.length < 1) ex.type = 'type'; // kho quá nhỏ để ra phương án nhiễu
    else ex.choices = shuffleArr([w[field]].concat(dis));
  }
  const answered = st.answered;
  const promptLabel = ex.type === 'meaning' ? 'Chọn nghĩa đúng' : (ex.type === 'word' ? 'Chọn từ tiếng Anh đúng' : 'Gõ lại từ tiếng Anh');
  const face = ex.type === 'meaning'
    ? '<div style="font-size:30px; font-weight:700;">' + escapeHtml(w.word) + '</div>' + (w.ipa ? '<div style="color:var(--ink-faint); margin-top:4px;">' + escapeHtml(w.ipa) + '</div>' : '') + '<button type="button" class="chip" style="margin:12px auto 0;">🔊 Nghe</button>'
    : '<div style="font-size:21px;">' + escapeHtml(w.meaning) + '</div>' + (w.pos ? '<div style="color:var(--ink-faint); margin-top:4px;">' + escapeHtml(w.pos) + '</div>' : '') + (ex.type === 'type' ? '<div style="letter-spacing:.14em; margin-top:10px; color:var(--ink-faint);">' + escapeHtml(revHintPattern(w.word)) + '</div>' : '');
  const fc = bigCard('<div style="font-size:12.5px; color:var(--ink-faint); margin-bottom:10px;">' + promptLabel + '</div>' + face);
  const spk = fc.querySelector('button');
  if(spk) spk.onclick = ()=> speakWord(w.word);

  if(ex.type === 'type'){
    const box = document.createElement('div');
    box.style.cssText = 'display:flex; flex-direction:column; gap:10px;';
    box.innerHTML = '<input type="text" id="lessonTypeInput" placeholder="Gõ từ tiếng Anh..." autocomplete="off" autocapitalize="off" spellcheck="false" style="width:100%; box-sizing:border-box; padding:14px; font-size:18px; border:1px solid var(--line); border-radius:12px; background:var(--bg); color:var(--ink);">';
    const inp = box.querySelector('input');
    if(answered){ inp.value = answered.given || ''; inp.disabled = true; }
    body.appendChild(box);
    if(!answered){
      const check = ()=>{
        const val = inp.value;
        if(!val.trim()){ toast('Hãy gõ từ tiếng Anh'); return; }
        lessonAnswer(normalizeRevAnswer(val) === normalizeRevAnswer(w.word), val);
      };
      inp.onkeydown = (e)=>{ if(e.key === 'Enter') check(); };
      primary('Kiểm tra', check);
      requestAnimationFrame(()=>{ const el = document.getElementById('lessonTypeInput'); if(el) el.focus(); });
    }
  } else {
    const correct = ex.type === 'meaning' ? w.meaning : w.word;
    ex.choices.forEach(ch=>{
      const b = document.createElement('button');
      b.type = 'button';
      let style = 'width:100%; text-align:left; padding:14px 16px; font-size:16px; border-radius:12px; cursor:pointer; border:1px solid var(--line); background:var(--bg-elev); color:var(--ink);';
      if(answered){
        if(ch === correct) style += ' background:var(--teal); color:#fff; border-color:var(--teal);';
        else if(ch === answered.given) style += ' background:var(--coral); color:#fff; border-color:var(--coral);';
        b.disabled = true;
      }
      b.style.cssText = style;
      b.textContent = ch;
      if(!answered) b.onclick = ()=> lessonAnswer(ch === correct, ch);
      body.appendChild(b);
    });
  }

  if(answered){
    const fb = document.createElement('div');
    fb.className = 'type-feedback ' + (answered.ok ? 'correct' : 'wrong');
    const right = ex.type === 'meaning' ? w.meaning : w.word;
    fb.textContent = answered.ok ? '✓ Chính xác!' : '✗ Đáp án đúng: ' + right;
    body.appendChild(fb);
    primary('Tiếp tục', lessonNext);
  }
  return wrap;
}
let lastLessonSpoken = '';

/* ---------------- GIẢM TẢI ÔN TẬP: chia nhỏ nợ ---------------- */
// Khi có quá nhiều từ cùng đến hạn (vd 1300 từ) thì không thể ôn hết trong 1 ngày. Cách xử lý chuẩn của
// các app ôn ngắt quãng: (1) mỗi ngày chỉ giao tối đa N từ (vocabReviewCap), ưu tiên từ dễ quên nhất;
// (2) chia phần nợ còn lại ra các ngày tới — chỉ dời NGÀY ôn, khoảng cách/độ khó của từ giữ nguyên.
let backlogPerDay = 100;

// Từ có thể dời: đã học, quá hạn, KHÔNG đang ở bậc phút (cần ôn sớm) và chưa ôn hôm nay.
function vocabBacklogCandidates(){
  const now = Date.now(), t0 = startOfTodayMs();
  const arr = [];
  for(const w of DATA.vocab){
    if(!vocabSeen(w) || !vocabIsDue(w, now)) continue;
    if(typeof w.learnStep === 'number') continue;
    if(w.lastReview !== undefined && w.lastReview >= t0) continue;
    arr.push(w);
  }
  arr.sort((a,b)=>reviewPriority(a, now) - reviewPriority(b, now));
  return arr;
}
function backlogPreview(perDay){
  const arr = vocabBacklogCandidates();
  const keep = Math.min(arr.length, Math.max(0, perDay - vocabReviewedToday()));
  const moved = arr.length - keep;
  return { total: arr.length, keep, moved, days: moved > 0 ? Math.ceil(moved / perDay) : 0 };
}
function applyBacklogSpread(perDay){
  const arr = vocabBacklogCandidates();
  const keep = Math.max(0, perDay - vocabReviewedToday());
  const toMove = arr.slice(keep);
  const t0 = startOfTodayMs();
  const undo = {};
  toMove.forEach((w, j)=>{
    const k = 1 + Math.floor(j / perDay);
    const newDue = t0 + k * 86400000 + (j % perDay) * 1000; // 00:00 ngày thứ k, giữ nguyên thứ tự ưu tiên
    undo[w.id] = [w.due, newDue];
    w.due = newDue;
  });
  normalizeProgress();
  DATA.progress.lastSpread = { at: Date.now(), perDay, moved: toMove.length, undo };
  DATA.settings.vocabReviewCap = perDay; // mức ôn mỗi ngày khớp với mức đã chia
  saveData();
  return toMove.length;
}
function undoBacklogSpread(){
  const sp = DATA.progress && DATA.progress.lastSpread;
  if(!sp) return 0;
  let n = 0;
  for(const id in sp.undo){
    const w = vocabById(id);
    if(w && w.due === sp.undo[id][1]){ w.due = sp.undo[id][0]; n++; } // chỉ hoàn tác từ chưa được ôn lại kể từ lúc dời
  }
  DATA.progress.lastSpread = null;
  saveData();
  return n;
}

function renderVocabBacklog(){
  const wrap = document.createElement('div');
  wrap.style.display = 'contents';
  const header = document.createElement('header');
  header.className = 'topbar';
  header.innerHTML = '<h1 class="display">Giảm tải ôn tập</h1>';
  wrap.appendChild(header);

  const main = document.createElement('main');
  const back = document.createElement('button');
  back.className = 'back-link'; back.textContent = '← Quay lại';
  back.onclick = ()=> setView('vocab');
  main.appendChild(back);

  normalizeProgress();
  const sp0 = DATA.progress.lastSpread;
  if(sp0 && Date.now() - sp0.at > 3 * 86400000) DATA.progress.lastSpread = null; // hết hạn hoàn tác

  const vst = vocabStats();
  const prev = backlogPreview(backlogPerDay);

  const card = document.createElement('div');
  card.style.cssText = 'margin:0 16px 14px; padding:14px 16px; background:var(--bg-elev); border:1px solid var(--line); border-radius:14px;';
  card.innerHTML =
    '<div style="font-weight:600; margin-bottom:4px;">Hôm nay có <b>' + vst.todayTotal + '</b> từ đến hạn ôn</div>' +
    '<div style="font-size:12.5px; color:var(--ink-faint); margin-bottom:8px;">Gồm ' + vst.learningCount + ' từ đang học lại (bậc phút) và các từ ôn lại; đã ôn hôm nay ' + vst.reviewedToday + (vst.cap > 0 ? '/' + vst.cap : '') + ' từ.</div>' +
    '<div style="font-size:13px; color:var(--ink-faint); line-height:1.6;">Không ai ôn nổi hàng nghìn từ trong một ngày. Chia nhỏ: mỗi ngày chỉ ôn một phần, ưu tiên những từ <b>dễ quên nhất</b> (quá hạn lâu so với khoảng ôn của chúng). Cách này chỉ dời <b>ngày ôn</b>, độ khó và khoảng cách của từ giữ nguyên.</div>';
  main.appendChild(card);

  const ctl = document.createElement('div');
  ctl.style.cssText = 'margin:0 16px 12px; display:flex; align-items:center; gap:10px; flex-wrap:wrap;';
  ctl.innerHTML = '<span style="font-size:14px;">Mỗi ngày ôn tối đa</span>';
  const sel = document.createElement('select');
  const perDayOpts = [30, 50, 100, 150, 200, 300, 400, 500, 700, 1000];
  if(perDayOpts.indexOf(backlogPerDay) < 0){ perDayOpts.push(backlogPerDay); perDayOpts.sort((a,b)=>a-b); }
  perDayOpts.forEach(n=>{
    const o = document.createElement('option');
    o.value = String(n); o.textContent = n + ' từ'; if(n === backlogPerDay) o.selected = true;
    sel.appendChild(o);
  });
  sel.onchange = ()=>{ backlogPerDay = Number(sel.value); render(); };
  ctl.appendChild(sel);
  main.appendChild(ctl);

  const pv = document.createElement('div');
  pv.style.cssText = 'margin:0 16px 14px; padding:12px 14px; border:1px dashed var(--line); border-radius:12px; font-size:13.5px; line-height:1.7;';
  pv.innerHTML = prev.moved > 0
    ? 'Hôm nay giữ <b>' + prev.keep + '</b> từ (từ dễ quên nhất). Dời <b>' + prev.moved + '</b> từ sang <b>' + prev.days + '</b> ngày tới, mỗi ngày khoảng ' + backlogPerDay + ' từ. Từ đang học ngắn hạn (bậc phút) và từ đã ôn hôm nay không bị dời.'
    : 'Với mức ' + backlogPerDay + ' từ/ngày thì chưa có gì cần dời (có ' + prev.total + ' từ quá hạn cần ôn).';
  main.appendChild(pv);

  const go = document.createElement('button');
  go.className = 'reveal-btn';
  go.disabled = prev.moved === 0;
  go.textContent = prev.moved > 0 ? '📅 Chia nhỏ: dời ' + prev.moved + ' từ sang ' + prev.days + ' ngày tới' : 'Không cần chia nhỏ';
  go.onclick = ()=>{
    if(!confirm('Dời ' + prev.moved + ' từ sang ' + prev.days + ' ngày tới (mỗi ngày ~' + backlogPerDay + ' từ)?\n\nBạn có thể hoàn tác trong 3 ngày nếu những từ đó chưa được ôn lại.')) return;
    const n = applyBacklogSpread(backlogPerDay);
    toast('Đã chia nhỏ ' + n + ' từ ✓');
    setView('vocab');
  };
  main.appendChild(go);

  const sp = DATA.progress.lastSpread;
  if(sp){
    const undo = document.createElement('button');
    undo.className = 'reveal-btn';
    undo.style.cssText = 'background:var(--bg-elev); color:var(--ink); box-shadow:none; border:1px solid var(--line);';
    undo.textContent = '↩️ Hoàn tác lần chia gần nhất (' + sp.moved + ' từ)';
    undo.onclick = ()=>{ const n = undoBacklogSpread(); toast('Đã hoàn tác ' + n + ' từ'); render(); };
    main.appendChild(undo);
  }

  wrap.appendChild(main);
  return wrap;
}

function renderVocabBulk(){
  const wrap = document.createElement('div');
  wrap.style.display = 'contents';

  const header = document.createElement('header');
  header.className = 'topbar';
  header.innerHTML = `<h1 class="display">Thêm nhiều từ</h1>`;
  wrap.appendChild(header);

  const main = document.createElement('main');
  const back = document.createElement('button');
  back.className = 'back-link'; back.textContent = '← Quay lại';
  back.onclick = ()=>{ vocabBulkRows = []; vocabBulkBusy = false; setView('vocab'); };
  main.appendChild(back);

  const inputStyle = 'width:100%; box-sizing:border-box; border:1px solid var(--line); background:var(--bg-elev); color:inherit; border-radius:10px; padding:8px 10px; font:inherit; font-size:14px;';

  // ---- Bước 1: dán danh sách ----
  const f = document.createElement('div');
  f.className = 'field';
  f.innerHTML = `<label>Danh sách từ (mỗi dòng 1 từ, hoặc dán theo mẫu Nhập nhanh)</label>`;
  const ta = document.createElement('textarea');
  ta.rows = 6;
  ta.placeholder = 'Nhập nhanh (tối đa ' + QUICK_IMPORT_MAX + ' từ/lượt):\ntourism /ˈtʊə.rɪ.zəm/ (n): Ngành du lịch.\nEx: Tourism plays a crucial role. (Du lịch đóng vai trò quan trọng.)\n\nHoặc mỗi dòng 1 từ:\nubiquitous\nmake a decision - đưa ra quyết định';
  ta.value = vocabBulkText;
  ta.oninput = ()=>{
    vocabBulkText = ta.value;
    if(typeof lookupBtn !== 'undefined' && !vocabBulkBusy) lookupBtn.textContent = parseQuickEntries(ta.value).length ? '⚡ Nhập nhanh' : '🔎 Tra tất cả';
  };
  f.appendChild(ta);
  main.appendChild(f);

  const hint = document.createElement('div');
  hint.style.cssText = 'font-size:12px; color:var(--ink-faint); margin:-6px 0 10px;';
  hint.textContent = 'Nhập nhanh: "từ /phiên âm/ (loại từ): nghĩa", tuỳ chọn dòng "Nghĩa tiếng Anh: ...", rồi dòng "Ex: ví dụ" — tách sẵn, không cần tra. Kiểu 1 từ/dòng thì gõ "từ - nghĩa" hoặc để app tự dịch.';
  main.appendChild(hint);

  // chủ đề chung cho cả lượt
  const topicRow = document.createElement('label');
  topicRow.className = 'select-row';
  topicRow.innerHTML = `<span class="select-row-label">Chủ đề</span><span class="select-row-value">${vocabBulkTopic && vocabTopicById(vocabBulkTopic) ? escapeHtml(vocabTopicPath(vocabBulkTopic).map(t=>t.name).join(' › ')) : 'Chưa phân loại'}</span>`;
  const topicSel = document.createElement('select');
  topicSel.className = 'select-row-input';
  const none = document.createElement('option'); none.value = ''; none.textContent = 'Chưa phân loại';
  topicSel.appendChild(none);
  flattenVocabTopics(null).forEach(({topic:t, depth})=>{
    const o = document.createElement('option');
    o.value = t.id; o.textContent = (depth>0 ? '—'.repeat(depth)+' ' : '') + t.name;
    if(t.id===vocabBulkTopic) o.selected = true;
    topicSel.appendChild(o);
  });
  topicSel.onchange = ()=>{ vocabBulkTopic = topicSel.value || null; render(); };
  topicRow.appendChild(topicSel);
  const topicGroup = document.createElement('div');
  topicGroup.className = 'select-row-group';
  topicGroup.appendChild(topicRow);
  main.appendChild(topicGroup);

  const lookupBtn = document.createElement('button');
  lookupBtn.className = 'save-btn';
  lookupBtn.textContent = vocabBulkBusy ? 'Đang tra…' : (parseQuickEntries(vocabBulkText).length ? '⚡ Nhập nhanh' : '🔎 Tra tất cả');
  lookupBtn.disabled = vocabBulkBusy;
  const progress = document.createElement('div');
  progress.id = 'vocabBulkProgress';
  progress.style.cssText = 'font-size:13px; color:var(--ink-faint); margin:8px 0;';
  progress.textContent = vocabBulkProgress;

  lookupBtn.onclick = async ()=>{
    const quick = parseQuickEntries(ta.value);
    if(quick.length){
      const picked = quick.slice(0, QUICK_IMPORT_MAX);
      const existing = new Set(DATA.vocab.map(w=>w.word.trim().toLowerCase()));
      const seen = new Set();
      vocabBulkRows = picked.map(e=>{
        const key = e.word.toLowerCase();
        const dup = existing.has(key) || seen.has(key);
        seen.add(key);
        return { id: uid(), word:e.word, pos:e.pos, ipa:e.ipa, meaning:e.meaning, meaningEn:e.meaningEn||'', example:e.example, composed:false, dup, selected:!dup };
      });
      vocabBulkQuick = true;
      // Còn dư (dán hơn 20 từ) → giữ lại phần chưa xử lý trong ô nhập cho lượt sau.
      const rest = quick.slice(QUICK_IMPORT_MAX);
      vocabBulkRemaining = rest.length ? ta.value.split(/\r?\n/).slice(rest[0].line).join('\n') : '';
      if(rest.length) toast('Chỉ xử lý ' + QUICK_IMPORT_MAX + ' từ mỗi lượt — còn ' + rest.length + ' từ để lượt sau');
      render();
      return;
    }
    vocabBulkQuick = false; vocabBulkRemaining = '';
    const entries = parseBulkLines(ta.value).slice(0, 60);
    if(!entries.length){ toast('Hãy dán ít nhất 1 từ'); return; }
    vocabBulkText = ta.value;
    vocabBulkBusy = true; vocabBulkRows = [];
    const existing = new Set(DATA.vocab.map(w=>w.word.trim().toLowerCase()));
    const results = new Array(entries.length);
    let done = 0, next = 0;
    vocabBulkProgress = 'Đang tra 0/' + entries.length;
    render();
    const setProg = ()=>{
      vocabBulkProgress = 'Đang tra ' + done + '/' + entries.length;
      const el = document.getElementById('vocabBulkProgress');
      if(el) el.textContent = vocabBulkProgress;
    };
    const worker = async ()=>{
      while(next < entries.length){
        const i = next++;
        let row;
        try{ row = await lookupBulkEntry(entries[i]); }
        catch(e){ row = { id: uid(), word: entries[i].word, pos:'', ipa:'', meaning: entries[i].meaning||'', composed:false, dup:false, selected:true }; }
        if(existing.has(row.word.toLowerCase())){ row.dup = true; row.selected = false; }
        results[i] = row; done++; setProg();
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    vocabBulkRows = results.filter(Boolean);
    vocabBulkBusy = false; vocabBulkProgress = '';
    if(VIEW === 'vocab-bulk') render();
  };
  main.appendChild(lookupBtn);
  main.appendChild(progress);

  // ---- Bước 2: xem lại, sửa, bỏ chọn ----
  if(vocabBulkRows.length){
    const title = document.createElement('div');
    title.className = 'section-label';
    title.textContent = vocabBulkQuick ? 'Xem lại trước khi lưu' : 'Xem lại trước khi lưu (bản dịch máy — nên kiểm tra)';
    main.appendChild(title);

    const counter = document.createElement('div');
    const updateCounter = ()=>{
      const n = vocabBulkRows.filter(r=>r.selected).length;
      counter.textContent = 'Đã chọn ' + n + '/' + vocabBulkRows.length + ' từ';
      saveBtn.textContent = 'Lưu ' + n + ' từ';
      saveBtn.disabled = n === 0;
    };
    counter.style.cssText = 'font-size:13px; color:var(--ink-faint); margin-bottom:8px;';
    const saveBtn = document.createElement('button');
    saveBtn.className = 'save-btn';

    vocabBulkRows.forEach(r=>{
      const card = document.createElement('div');
      card.style.cssText = 'background:var(--bg-elev); border:1px solid var(--line); border-radius:12px; padding:10px 12px; margin-bottom:10px; display:flex; flex-direction:column; gap:6px;';
      const top = document.createElement('label');
      top.style.cssText = 'display:flex; align-items:center; gap:8px; font-size:13px;';
      const cb = document.createElement('input');
      cb.type = 'checkbox'; cb.checked = r.selected;
      cb.onchange = ()=>{ r.selected = cb.checked; updateCounter(); };
      top.appendChild(cb);
      const wordIn = document.createElement('input');
      wordIn.type = 'text'; wordIn.value = r.word; wordIn.style.cssText = inputStyle + 'font-weight:600;';
      wordIn.oninput = ()=>{ r.word = wordIn.value; };
      top.appendChild(wordIn);
      card.appendChild(top);
      if(r.dup){
        const d = document.createElement('div');
        d.style.cssText = 'font-size:12px; color:var(--ink-faint);';
        d.textContent = 'Từ này đã có trong kho — mặc định không lưu lại.';
        card.appendChild(d);
      }
      const line2 = document.createElement('div');
      line2.style.cssText = 'display:flex; gap:6px;';
      const posIn = document.createElement('input');
      posIn.type = 'text'; posIn.placeholder = 'loại từ'; posIn.value = r.pos; posIn.style.cssText = inputStyle + 'width:80px; flex:none;';
      posIn.oninput = ()=>{ r.pos = posIn.value; };
      const ipaIn = document.createElement('input');
      ipaIn.type = 'text'; ipaIn.placeholder = 'phiên âm'; ipaIn.value = r.ipa; ipaIn.style.cssText = inputStyle;
      ipaIn.oninput = ()=>{ r.ipa = ipaIn.value; };
      line2.appendChild(posIn); line2.appendChild(ipaIn);
      card.appendChild(line2);
      if(r.composed){
        const c = document.createElement('div');
        c.style.cssText = 'font-size:12px; color:var(--ink-faint);';
        c.textContent = 'Phiên âm ghép tự động — kiểm tra lại trọng âm.';
        card.appendChild(c);
      }
      const meaningIn = document.createElement('input');
      meaningIn.type = 'text'; meaningIn.placeholder = 'nghĩa (bắt buộc)'; meaningIn.value = r.meaning; meaningIn.style.cssText = inputStyle;
      meaningIn.oninput = ()=>{ r.meaning = meaningIn.value; };
      card.appendChild(meaningIn);
      const enIn = document.createElement('input');
      enIn.type = 'text'; enIn.placeholder = 'nghĩa tiếng Anh (tuỳ chọn)'; enIn.value = r.meaningEn || ''; enIn.style.cssText = inputStyle;
      enIn.oninput = ()=>{ r.meaningEn = enIn.value; };
      card.appendChild(enIn);
      const exIn = document.createElement('input');
      exIn.type = 'text'; exIn.placeholder = 'ví dụ (tuỳ chọn)'; exIn.value = r.example || ''; exIn.style.cssText = inputStyle;
      exIn.oninput = ()=>{ r.example = exIn.value; };
      card.appendChild(exIn);
      main.appendChild(card);
    });
    main.appendChild(counter);

    saveBtn.onclick = async ()=>{
      const picked = vocabBulkRows.filter(r=>r.selected);
      const missing = picked.filter(r=>!r.word.trim() || !r.meaning.trim());
      if(missing.length){ toast('Còn ' + missing.length + ' từ chưa có nghĩa — hãy điền hoặc bỏ chọn'); return; }
      const now = Date.now();
      picked.forEach(r=>{
        DATA.vocab.push({id:uid(), word:r.word.trim(), meaning:r.meaning.trim(), ipa:r.ipa.trim(), pos:r.pos.trim(), example:(r.example||'').trim(), meaningEn:(r.meaningEn||'').trim(), topicId:vocabBulkTopic || null, familyId:null, collocations:[], ease:2.5, interval:0, reps:0, due:now});
      });
      toast('Đã thêm ' + picked.length + ' từ vựng ✓');
      const wasQuick = vocabBulkQuick;
      vocabBulkRows = [];
      vocabBulkText = wasQuick ? vocabBulkRemaining : '';
      vocabBulkRemaining = ''; vocabBulkQuick = false;
      await saveData();
      // Nhập nhanh → ở lại màn này để dán lượt tiếp theo; kiểu cũ thì về danh sách.
      if(wasQuick){ render(); window.scrollTo(0,0); } else setView('vocab');
    };
    main.appendChild(saveBtn);
    updateCounter();
  }

  wrap.appendChild(main);
  return wrap;
}

function renderVocabAdd(){
  const wrap = document.createElement('div');
  wrap.style.display = 'contents';

  const editing = editVocabId ? vocabById(editVocabId) : null;

  // Đang sửa từ có sẵn → luôn hiện đúng chủ đề của từ đó. Đang thêm từ mới →
  // giữ nguyên lựa chọn lần trước (thêm nhiều từ liền cùng 1 chủ đề cho
  // nhanh), trừ khi chủ đề đó vừa bị xoá ở nơi khác.
  if(editing){
    addVocabTopicChoice = editing.topicId || null;
    addVocabFamilyChoice = editing.familyId || null;
  } else {
    if(addVocabTopicChoice && !vocabTopicById(addVocabTopicChoice)) addVocabTopicChoice = null;
    if(addVocabFamilyChoice && !wordFamilyById(addVocabFamilyChoice)) addVocabFamilyChoice = null;
  }

  // Nạp danh sách collocation đang soạn — CHỈ nạp lại khi vừa chuyển sang
  // sửa 1 từ khác (hoặc vừa mở màn thêm mới), không nạp lại mỗi lần
  // render() để không mất các cụm người dùng vừa thêm/sửa dở trong lúc
  // đang ở màn hình này (vd. sau khi chọn Chủ đề khiến cả màn dựng lại).
  const vocabAddKey = editing ? editing.id : null;
  if(vocabAddLoadedFor !== vocabAddKey){
    addVocabCollocations = editing ? (editing.collocations||[]).map(c=>({...c})) : [];
    vocabAddLoadedFor = vocabAddKey;
  }

  if(!vocabAddDraft || vocabAddDraft.key !== vocabAddKey){
    vocabAddDraft = {
      key: vocabAddKey,
      word: editing ? editing.word : '', pos: editing ? editing.pos : '',
      ipa: editing ? editing.ipa : '', meaning: editing ? editing.meaning : '',
      meaningEn: editing ? (editing.meaningEn||'') : '',
      mnemonic: editing ? (editing.mnemonic||'') : '',
      example: editing ? editing.example : ''
    };
  }
  const draft = vocabAddDraft;

  const header = document.createElement('header');
  header.className = 'topbar';
  header.innerHTML = `<h1 class="display">${editing ? 'Sửa từ vựng' : 'Từ vựng mới'}</h1>`;
  wrap.appendChild(header);

  const main = document.createElement('main');
  let _draftTimer = null;
  main.addEventListener('input', ()=>{ clearTimeout(_draftTimer); _draftTimer = setTimeout(persistVocabAddDraft, 500); });

  const back = document.createElement('button');
  back.className = 'back-link'; back.textContent = '← Quay lại';
  back.onclick = ()=>{ editVocabId = null; addVocabCollocations = []; vocabAddLoadedFor = undefined; resetVocabAddDraft(); setView('vocab'); };
  main.appendChild(back);

  function field(labelText, id, placeholder, value, isTextarea){
    const f = document.createElement('div');
    f.className = 'field';
    f.innerHTML = `<label>${labelText}</label>`;
    const el = document.createElement(isTextarea ? 'textarea' : 'input');
    if(!isTextarea) el.type = 'text'; else el.rows = 2;
    el.id = id;
    el.placeholder = placeholder || '';
    el.value = value || '';
    f.appendChild(el);
    main.appendChild(f);
    return el;
  }

  const wordEl = field('Từ (tiếng Anh)', 'vocabWordInput', 'Ví dụ: ubiquitous', draft.word);
  const posEl = field('Loại từ (tuỳ chọn)', 'vocabPosInput', 'n. / v. / adj. / adv. ...', draft.pos);
  const posChips = document.createElement('div');
  posChips.style.cssText = 'display:flex; gap:8px; margin:-10px 0 4px;';
  POS_QUICK_PICKS.forEach(p=>{
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip' + (posEl.value===p ? ' active' : '');
    chip.textContent = p;
    chip.onclick = ()=>{
      posEl.value = p;
      posChips.querySelectorAll('.chip').forEach(c=>c.classList.remove('active'));
      chip.classList.add('active');
    };
    posChips.appendChild(chip);
  });
  main.appendChild(posChips);

  // -- Chủ đề (giống kiểu chọn "Bộ" bên màn Thêm thẻ, hỗ trợ chủ đề con) --
  const topicGroup = document.createElement('div');
  topicGroup.className = 'select-row-group';
  const topicRow = document.createElement('label');
  topicRow.className = 'select-row';
  const currentTopicLabel = addVocabTopicChoice ? vocabTopicPath(addVocabTopicChoice).map(t=>t.name).join(' › ') : '';
  topicRow.innerHTML = `
    <span class="select-row-label">Chủ đề</span>
    <span class="select-row-value">${currentTopicLabel ? escapeHtml(currentTopicLabel) : 'Chưa phân loại'}</span>
  `;
  const topicSelect = document.createElement('select');
  topicSelect.className = 'select-row-input';
  const noneOpt = document.createElement('option');
  noneOpt.value = ''; noneOpt.textContent = 'Chưa phân loại';
  if(!addVocabTopicChoice) noneOpt.selected = true;
  topicSelect.appendChild(noneOpt);
  flattenVocabTopics(null).forEach(({topic:t, depth})=>{
    const opt = document.createElement('option');
    opt.value = t.id; opt.textContent = (depth>0 ? '—'.repeat(depth)+' ' : '') + t.name;
    if(t.id===addVocabTopicChoice) opt.selected = true;
    topicSelect.appendChild(opt);
  });
  const newTopicOpt = document.createElement('option');
  newTopicOpt.value = '__new__'; newTopicOpt.textContent = '+ Chủ đề mới…';
  topicSelect.appendChild(newTopicOpt);
  topicSelect.onchange = ()=>{
    if(topicSelect.value==='__new__'){
      editVocabTopicId = null;
      newVocabTopicParentId = null;
      vocabTopicModalOpen = true;
      render();
      return;
    }
    addVocabTopicChoice = topicSelect.value || null;
    render();
  };
  topicRow.appendChild(topicSelect);
  topicGroup.appendChild(topicRow);
  main.appendChild(topicGroup);

  // -- Họ từ (gom các dạng biến thể beauty/beautiful/beautifully... lại 1
  // nhóm) — chọn giống hệt kiểu chọn Chủ đề ở trên, nhưng không phân cấp. --
  const familyGroup = document.createElement('div');
  familyGroup.className = 'select-row-group';
  const familyRow = document.createElement('label');
  familyRow.className = 'select-row';
  const currentFamilyLabel = addVocabFamilyChoice ? (wordFamilyById(addVocabFamilyChoice)?.name || '') : '';
  familyRow.innerHTML = `
    <span class="select-row-label">Họ từ</span>
    <span class="select-row-value">${currentFamilyLabel ? escapeHtml(currentFamilyLabel) : 'Không thuộc họ từ nào'}</span>
  `;
  const familySelect = document.createElement('select');
  familySelect.className = 'select-row-input';
  const noneFamilyOpt = document.createElement('option');
  noneFamilyOpt.value = ''; noneFamilyOpt.textContent = 'Không thuộc họ từ nào';
  if(!addVocabFamilyChoice) noneFamilyOpt.selected = true;
  familySelect.appendChild(noneFamilyOpt);
  allWordFamiliesSorted().forEach(f=>{
    const opt = document.createElement('option');
    opt.value = f.id; opt.textContent = f.name;
    if(f.id===addVocabFamilyChoice) opt.selected = true;
    familySelect.appendChild(opt);
  });
  const newFamilyOpt = document.createElement('option');
  newFamilyOpt.value = '__new__'; newFamilyOpt.textContent = '+ Họ từ mới…';
  familySelect.appendChild(newFamilyOpt);
  familySelect.onchange = ()=>{
    if(familySelect.value==='__new__'){
      editVocabFamilyId = null;
      vocabFamilyModalOpen = true;
      render();
      return;
    }
    addVocabFamilyChoice = familySelect.value || null;
    render();
  };
  familyRow.appendChild(familySelect);
  familyGroup.appendChild(familyRow);
  main.appendChild(familyGroup);

  // ---- Gợi ý họ từ tự động (quy tắc hậu tố + lọc theo từ điển, offline) ----
  const famSuggestRow = document.createElement('div');
  famSuggestRow.style.cssText = 'margin:-6px 0 4px;';
  const famSuggestBtn = document.createElement('button');
  famSuggestBtn.type = 'button';
  famSuggestBtn.className = 'chip';
  famSuggestBtn.textContent = '🧬 Gợi ý họ từ';
  const famSuggestPanel = document.createElement('div');
  famSuggestPanel.style.cssText = 'display:none; background:var(--bg-elev); border:1px solid var(--line); border-radius:12px; padding:12px 14px; margin:8px 0 4px; font-size:13px;';
  famSuggestBtn.onclick = async ()=>{
    const w = wordEl.value.trim();
    if(!w){ toast('Hãy nhập từ tiếng Anh trước'); return; }
    famSuggestBtn.disabled = true;
    famSuggestBtn.textContent = 'Đang tìm…';
    await loadIpaBigDict();
    const res = wordFamilyCandidates(w);
    famSuggestBtn.disabled = false;
    famSuggestBtn.textContent = '🧬 Gợi ý họ từ';
    if(!res){
      famSuggestPanel.style.display = 'none';
      toast('Không tìm thấy từ cùng họ trong từ điển');
      return;
    }
    famSuggestPanel.style.display = 'block';
    famSuggestPanel.innerHTML = '<div style="color:var(--ink-faint); margin-bottom:6px;">Các từ có thể cùng họ (đoán theo hậu tố, hãy tự kiểm tra):</div>' +
      res.items.map(it=>`<div style="padding:3px 0;"><b>${escapeHtml(it.word)}</b>${it.pos ? ` <span style="color:var(--ink-faint);">(${escapeHtml(it.pos)}?)</span>` : ''} <span style="color:var(--ink-faint);">${escapeHtml(it.ipa)}</span></div>`).join('');
    const mkBtn = document.createElement('button');
    mkBtn.type = 'button'; mkBtn.className = 'chip'; mkBtn.style.marginTop = '8px';
    mkBtn.textContent = `Tạo/chọn họ từ “${res.root}”`;
    mkBtn.onclick = async ()=>{
      let f = DATA.wordFamilies.find(x=>x.name.toLowerCase() === res.root.toLowerCase());
      if(!f){ f = { id: uid(), name: res.root }; DATA.wordFamilies.push(f); await saveData(); }
      addVocabFamilyChoice = f.id;
      // Cập nhật ô chọn tại chỗ (không render() lại để khỏi mất chữ đang gõ dở)
      if(![...familySelect.options].some(o=>o.value===f.id)){
        const o = document.createElement('option');
        o.value = f.id; o.textContent = f.name;
        familySelect.insertBefore(o, newFamilyOpt);
      }
      familySelect.value = f.id;
      const valSpan = familyRow.querySelector('.select-row-value');
      if(valSpan) valSpan.textContent = f.name;
      toast('Đã chọn họ từ “' + f.name + '”');
    };
    famSuggestPanel.appendChild(mkBtn);
  };
  famSuggestRow.appendChild(famSuggestBtn);
  main.appendChild(famSuggestRow);
  main.appendChild(famSuggestPanel);

  // Xem trước các từ khác đã có trong họ này ngay khi chọn — để biết mình
  // đang gom đúng nhóm, không cần lưu rồi mới xem lại.
  if(addVocabFamilyChoice){
    const members = wordsInFamily(addVocabFamilyChoice, editing ? editing.id : null);
    const preview = document.createElement('div');
    preview.style.cssText = 'background:var(--bg-elev); border:1px solid var(--line); border-radius:12px; padding:12px 14px; margin:-10px 0 4px; font-size:13px;';
    if(members.length===0){
      preview.innerHTML = `<span style="color:var(--ink-faint);">Đây sẽ là từ đầu tiên trong họ "${escapeHtml(wordFamilyById(addVocabFamilyChoice)?.name||'')}".</span>`;
    } else {
      preview.innerHTML = `<div style="color:var(--ink-faint); margin-bottom:6px;">Các từ khác đã có trong họ này:</div>` +
        members.map(m=>`<div style="padding:3px 0;"><b>${escapeHtml(m.word)}</b>${m.pos ? ` <span style="color:var(--ink-faint);">(${escapeHtml(m.pos)})</span>` : ''} — ${escapeHtml(m.meaning)}</div>`).join('');
    }
    main.appendChild(preview);
  }

  const ipaEl = field('Phiên âm IPA (tuỳ chọn)', 'vocabIpaInput', 'Ví dụ: /juːˈbɪkwɪtəs/', draft.ipa);

  // Tự động điền phiên âm: khi rời khỏi ô "Từ" mà ô IPA đang trống, tự tra
  // và điền vào — không ghi đè nếu người dùng đã tự gõ (hoặc đã có sẵn lúc
  // sửa từ cũ). Có thêm nút để chủ động tra lại/tra lần đầu.
  let ipaFetchToken = 0;
  wordEl.addEventListener('blur', async ()=>{
    const w = wordEl.value.trim();
    if(!w || ipaEl.value.trim()) return;
    const myToken = ++ipaFetchToken;
    const ipa = await fetchIpaFor(w);
    if(myToken !== ipaFetchToken) return; // đã đổi từ khác trong lúc chờ
    if(ipa && !ipaEl.value.trim()){ ipaEl.value = ipa; if(lastIpaComposed) toast('Phiên âm được ghép tự động từ các từ thành phần — nên kiểm tra lại trọng âm'); }
  });

  const ipaAutoRow = document.createElement('div');
  ipaAutoRow.style.cssText = 'margin:-10px 0 4px;';
  const ipaAutoBtn = document.createElement('button');
  ipaAutoBtn.type = 'button';
  ipaAutoBtn.className = 'chip';
  ipaAutoBtn.textContent = '🔎 Tự động điền phiên âm';
  ipaAutoBtn.onclick = async ()=>{
    const w = wordEl.value.trim();
    if(!w){ toast('Hãy nhập từ tiếng Anh trước'); return; }
    const myToken = ++ipaFetchToken;
    ipaAutoBtn.disabled = true;
    ipaAutoBtn.textContent = 'Đang tra…';
    const ipa = await fetchIpaFor(w);
    if(myToken === ipaFetchToken){
      ipaAutoBtn.disabled = false;
      ipaAutoBtn.textContent = '🔎 Tự động điền phiên âm';
      if(ipa){ ipaEl.value = ipa; if(lastIpaComposed) toast('Phiên âm được ghép tự động từ các từ thành phần — nên kiểm tra lại trọng âm'); }
      else toast('Không tra được phiên âm cho từ này');
    }
  };
  ipaAutoRow.appendChild(ipaAutoBtn);
  main.appendChild(ipaAutoRow);

  const meaningEl = field('Nghĩa', 'vocabMeaningInput', 'Ví dụ: có mặt khắp nơi', draft.meaning, true);

  // Tự động điền nghĩa tiếng Việt: dịch từ/cụm tiếng Anh sang tiếng Việt.
  // Đây là bản dịch máy nên chỉ mang tính gợi ý — người dùng nên xem lại và
  // sửa cho sát nghĩa/văn cảnh mình cần trước khi lưu.
  const meaningAutoRow = document.createElement('div');
  meaningAutoRow.style.cssText = 'margin:-10px 0 4px;';
  const meaningAutoBtn = document.createElement('button');
  meaningAutoBtn.type = 'button';
  meaningAutoBtn.className = 'chip';
  meaningAutoBtn.textContent = '🌐 Tự động điền nghĩa';
  let meaningFetchToken = 0;
  meaningAutoBtn.onclick = async ()=>{
    const w = document.getElementById('vocabWordInput').value.trim();
    if(!w){ toast('Hãy nhập từ tiếng Anh trước'); return; }
    const myToken = ++meaningFetchToken;
    meaningAutoBtn.disabled = true;
    meaningAutoBtn.textContent = 'Đang dịch…';
    const meaning = await fetchMeaningFor(w);
    if(myToken === meaningFetchToken){
      meaningAutoBtn.disabled = false;
      meaningAutoBtn.textContent = '🌐 Tự động điền nghĩa';
      if(meaning) meaningEl.value = meaning;
      else toast('Không dịch được từ này, hãy tự nhập nghĩa nhé');
    }
  };
  meaningAutoRow.appendChild(meaningAutoBtn);
  main.appendChild(meaningAutoRow);

  // Tự động dịch: tự tra loại từ + dịch nghĩa khi bạn gõ xong từ (ngừng gõ ~0,7
  // giây, hoặc rời ô "Từ"). Chỉ điền khi ô Nghĩa/Loại từ còn trống HOẶC vẫn đang
  // là giá trị app tự điền lần trước (nên đổi sang từ khác thì nghĩa cũ được
  // thay mới); nếu bạn đã tự gõ/sửa thì không ghi đè.
  let autoMeaningToken = 0;
  const lastAuto = { word: '', meaning: '', pos: '' };
  async function autoFillMeaningNow(userInitiated){
    const w = wordEl.value.trim();
    if(w.length < 2) return;
    const meaningFree = !meaningEl.value.trim() || meaningEl.value === lastAuto.meaning;
    if(!meaningFree) return;
    if(w.toLowerCase() === lastAuto.word && meaningEl.value === lastAuto.meaning) return;
    const myToken = ++autoMeaningToken;
    const oldPlaceholder = meaningEl.placeholder;
    meaningEl.placeholder = 'Đang dịch…';
    let pos = '', meaning = '';
    try{
      const info = await fetchWordInfo(w);
      if(info && info.length){
        pos = info[0].pos;
        meaning = (await guessMeaningForPos(w, info[0])) || '';
      }
      if(!meaning) meaning = (await fetchMeaningFor(w)) || '';
    }catch(e){ /* xử lý bên dưới */ }
    if(myToken !== autoMeaningToken) return;
    meaningEl.placeholder = oldPlaceholder;
    if(wordEl.value.trim() !== w) return; // đã đổi sang từ khác
    if(!meaning){
      toast('Không tự dịch được — kiểm tra mạng rồi bấm 🌐 Tự động điền nghĩa');
      return;
    }
    if(!meaningEl.value.trim() || meaningEl.value === lastAuto.meaning){
      meaningEl.value = meaning;
      lastAuto.meaning = meaning;
    }
    if(pos && (!posEl.value.trim() || posEl.value === lastAuto.pos)){
      posEl.value = pos;
      lastAuto.pos = pos;
      posChips.querySelectorAll('.chip').forEach(c=>c.classList.toggle('active', c.textContent===pos));
    }
    lastAuto.word = w.toLowerCase();
    syncVocabAddDraft();
    persistVocabAddDraft();
  }
  let autoMeaningTimer = null;
  wordEl.addEventListener('input', ()=>{
    clearTimeout(autoMeaningTimer);
    autoMeaningTimer = setTimeout(async ()=>{
      autoFillMeaningNow(false);
      // phiên âm cũng tự điền luôn khi ngừng gõ (không đợi rời ô)
      const w = wordEl.value.trim();
      if(w.length >= 2 && !ipaEl.value.trim()){
        const ipa = await fetchIpaFor(w);
        if(ipa && wordEl.value.trim() === w && !ipaEl.value.trim()){ ipaEl.value = ipa; syncVocabAddDraft(); persistVocabAddDraft(); }
      }
    }, 700);
  });
  wordEl.addEventListener('blur', ()=>{ clearTimeout(autoMeaningTimer); autoFillMeaningNow(true); });
  wordEl.addEventListener('keydown', (e)=>{ if(e.key==='Enter'){ e.preventDefault(); wordEl.blur(); } });

  // ---- Tra loại từ + nghĩa theo TỪNG loại từ (n./v./adj./...) ----
  const posInfoRow = document.createElement('div');
  posInfoRow.style.cssText = 'margin:-6px 0 4px;';
  const posInfoBtn = document.createElement('button');
  posInfoBtn.type = 'button';
  posInfoBtn.className = 'chip';
  const POS_INFO_LABEL = '📚 Tra loại từ & nghĩa theo loại từ';
  posInfoBtn.textContent = POS_INFO_LABEL;
  const posInfoPanel = document.createElement('div');
  posInfoPanel.style.cssText = 'display:none; background:var(--bg-elev); border:1px solid var(--line); border-radius:12px; padding:12px 14px; margin:8px 0 4px; font-size:13px;';
  let posInfoToken = 0;
  posInfoBtn.onclick = async ()=>{
    const w = wordEl.value.trim();
    if(!w){ toast('Hãy nhập từ tiếng Anh trước'); return; }
    const myToken = ++posInfoToken;
    posInfoBtn.disabled = true;
    posInfoBtn.textContent = 'Đang tra…';
    const items = await fetchWordInfo(w);
    let rows = [];
    if(items && items.length){
      rows = await Promise.all(items.map(async it => ({ ...it, vi: await guessMeaningForPos(w, it) })));
    }
    if(myToken !== posInfoToken) return;
    posInfoBtn.disabled = false;
    posInfoBtn.textContent = POS_INFO_LABEL;
    if(!rows.length){
      posInfoPanel.style.display = 'none';
      toast('Không tra được loại từ cho từ này — hãy tự nhập nhé');
      return;
    }
    posInfoPanel.style.display = 'block';
    posInfoPanel.innerHTML = '<div style="color:var(--ink-faint); margin-bottom:8px;">Chọn nghĩa đúng với loại từ bạn cần (bản dịch máy — nên xem lại):</div>';
    const exampleEl = document.getElementById('vocabExampleInput');
    rows.forEach(r=>{
      const row = document.createElement('div');
      row.style.cssText = 'padding:8px 0; border-top:1px solid var(--line);';
      row.innerHTML = `<div><b>${escapeHtml(r.pos)}</b> ${r.vi ? escapeHtml(r.vi) : '<span style="color:var(--ink-faint);">(chưa dịch được)</span>'}</div>
        <div style="color:var(--ink-faint); font-size:12px; margin:2px 0 6px;">${escapeHtml(r.def)}</div>`;
      const useBtn = document.createElement('button');
      useBtn.type = 'button'; useBtn.className = 'chip'; useBtn.textContent = 'Dùng nghĩa này';
      useBtn.onclick = ()=>{
        posEl.value = r.pos;
        if(r.vi) meaningEl.value = r.vi;
        if(exampleEl && !exampleEl.value.trim() && r.example) exampleEl.value = r.example;
        posChips.querySelectorAll('.chip').forEach(c=>c.classList.toggle('active', c.textContent===r.pos));
      };
      row.appendChild(useBtn);
      posInfoPanel.appendChild(row);
    });
    if(rows.length > 1){
      const allBtn = document.createElement('button');
      allBtn.type = 'button'; allBtn.className = 'chip'; allBtn.style.marginTop = '8px';
      allBtn.textContent = 'Ghép tất cả loại từ vào 1 thẻ';
      allBtn.onclick = ()=>{
        posEl.value = rows.map(r=>r.pos).join('/');
        meaningEl.value = rows.filter(r=>r.vi).map(r=>`(${r.pos}) ${r.vi}`).join('\n');
      };
      posInfoPanel.appendChild(allBtn);
    }
  };
  posInfoRow.appendChild(posInfoBtn);
  main.appendChild(posInfoRow);
  main.appendChild(posInfoPanel);

  field('Nghĩa tiếng Anh (tuỳ chọn)', 'vocabMeaningEnInput', 'Ví dụ: Suitable or good enough to live in.', draft.meaningEn, true);

  field('Mẹo nhớ (tuỳ chọn)', 'vocabMnemonicInput', 'Hình ảnh, từ gần âm tiếng Việt, câu chuyện riêng…', draft.mnemonic, true);

  field('Câu ví dụ (tuỳ chọn)', 'vocabExampleInput', 'Ví dụ: Smartphones have become ubiquitous.', draft.example, true);

  // -- Cụm từ hay đi kèm (collocation) — vd: make a decision, heavy rain...
  // Sát với dạng bài đề thi THPT hay kiểm tra collocation. Có gợi ý dựng
  // sẵn theo từ đang gõ, và cho thêm cụm tự do + tự gõ/tự dịch nghĩa. Khu
  // vực này tự vẽ lại riêng nó (renderColloBox), KHÔNG gọi render() toàn
  // trang, để không làm mất chữ đang gõ dở ở các ô khác phía trên.
  const colloField = document.createElement('div');
  colloField.className = 'field';
  colloField.innerHTML = `<label>Cụm từ hay đi kèm / Collocation (tuỳ chọn)</label>`;
  main.appendChild(colloField);

  const colloBox = document.createElement('div');
  main.appendChild(colloBox);

  function renderColloBox(){
    colloBox.innerHTML = '';

    const wordNow = (document.getElementById('vocabWordInput')?.value || '').trim().toLowerCase();
    const suggestions = collocationSuggestionsFor(wordNow)
      .filter(s => !addVocabCollocations.some(c=>c.phrase.toLowerCase()===s.phrase.toLowerCase()));

    if(suggestions.length>0){
      const sugLabel = document.createElement('div');
      sugLabel.style.cssText = 'font-size:11.5px; color:var(--ink-faint); margin-bottom:8px;';
      sugLabel.textContent = 'Gợi ý hay gặp trong đề thi — bấm để thêm:';
      colloBox.appendChild(sugLabel);
      const sugRow = document.createElement('div');
      sugRow.style.cssText = 'display:flex; flex-wrap:wrap; gap:8px; margin-bottom:14px;';
      suggestions.forEach(s=>{
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'chip chip-new';
        chip.textContent = '+ ' + s.phrase;
        chip.title = s.meaning;
        chip.onclick = ()=>{
          addVocabCollocations.push({id:uid(), phrase:s.phrase, meaning:s.meaning});
          renderColloBox();
        };
        sugRow.appendChild(chip);
      });
      colloBox.appendChild(sugRow);
    }

    addVocabCollocations.forEach(c=>{
      const row = document.createElement('div');
      row.style.cssText = 'display:flex; gap:8px; align-items:flex-start; margin-bottom:8px; background:var(--bg-elev); border:1px solid var(--line); border-radius:12px; padding:10px 12px;';
      row.innerHTML = `
        <div style="flex:1; min-width:0;">
          <div style="font-weight:600; font-size:13.5px;">🔗 ${escapeHtml(c.phrase)}</div>
          <input type="text" class="collo-meaning-input" placeholder="Nghĩa (tuỳ chọn)" value="${escapeHtml(c.meaning||'')}"
            style="width:100%; margin-top:5px; background:transparent; border:none; border-bottom:1px dashed var(--line); font-size:12.5px; color:var(--ink-soft); padding:3px 0; font-family:'Inter',sans-serif;">
        </div>
        <button type="button" class="collo-translate-btn" aria-label="Dịch nghĩa" title="Tự động dịch nghĩa" style="border:none; background:transparent; color:var(--ink-faint); cursor:pointer; font-size:14px; flex-shrink:0; padding:2px;">🌐</button>
        <button type="button" class="collo-del-btn" aria-label="Xoá cụm này" style="border:none; background:transparent; color:var(--ink-faint); cursor:pointer; font-size:16px; flex-shrink:0; padding:2px;">✕</button>
      `;
      const meaningInput = row.querySelector('.collo-meaning-input');
      meaningInput.oninput = (e)=>{ c.meaning = e.target.value; };
      row.querySelector('.collo-translate-btn').onclick = async ()=>{
        const translated = await fetchMeaningFor(c.phrase);
        if(translated){ c.meaning = translated; meaningInput.value = translated; }
        else toast('Không dịch được cụm này, hãy tự nhập nghĩa nhé');
      };
      row.querySelector('.collo-del-btn').onclick = ()=>{
        addVocabCollocations = addVocabCollocations.filter(x=>x.id!==c.id);
        renderColloBox();
      };
      colloBox.appendChild(row);
    });

    const addRow = document.createElement('div');
    addRow.style.cssText = 'display:flex; gap:8px;';
    const newInput = document.createElement('input');
    newInput.type = 'text';
    newInput.placeholder = 'Ví dụ: make a decision';
    newInput.style.cssText = 'flex:1; background:var(--bg-elev); border:1px solid var(--line); color:var(--white); border-radius:var(--radius-sm); padding:12px 14px; font-size:14px; font-family:\'Inter\',sans-serif;';
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'chip';
    addBtn.style.flexShrink = '0';
    addBtn.textContent = '+ Thêm';
    const doAdd = ()=>{
      const phrase = newInput.value.trim();
      if(!phrase){ toast('Hãy nhập cụm từ trước'); return; }
      addVocabCollocations.push({id:uid(), phrase, meaning:''});
      renderColloBox();
    };
    addBtn.onclick = doAdd;
    newInput.onkeydown = (e)=>{ if(e.key==='Enter'){ e.preventDefault(); doAdd(); } };
    addRow.appendChild(newInput);
    addRow.appendChild(addBtn);
    colloBox.appendChild(addRow);
  }
  renderColloBox();

  // Từ đang gõ thay đổi (rời khỏi ô Từ) → vẽ lại gợi ý collocation theo từ
  // mới, phòng trường hợp người dùng gõ từ rồi mới kéo xuống xem gợi ý.
  wordEl.addEventListener('blur', ()=> renderColloBox());

  const saveBtn = document.createElement('button');
  saveBtn.className = 'save-btn';
  saveBtn.textContent = editing ? 'Lưu thay đổi' : 'Lưu từ vựng';
  saveBtn.onclick = async ()=>{
    const word = document.getElementById('vocabWordInput').value.trim();
    const meaning = document.getElementById('vocabMeaningInput').value.trim();
    const ipa = document.getElementById('vocabIpaInput').value.trim();
    const pos = document.getElementById('vocabPosInput').value.trim();
    const example = document.getElementById('vocabExampleInput').value.trim();
    const meaningEn = (document.getElementById('vocabMeaningEnInput') || {value:''}).value.trim();
    const mnemonic = (document.getElementById('vocabMnemonicInput') || {value:''}).value.trim();
    const topicId = addVocabTopicChoice || null;
    const familyId = addVocabFamilyChoice || null;
    // Bỏ qua các dòng cụm từ bỏ trống (người dùng bấm + Thêm rồi lại xoá
    // trắng), giữ nguyên thứ tự và làm sạch khoảng trắng thừa.
    const collocations = addVocabCollocations
      .filter(c=>c.phrase && c.phrase.trim())
      .map(c=>({id:c.id, phrase:c.phrase.trim(), meaning:(c.meaning||'').trim()}));
    if(!word || !meaning){ toast('Hãy điền ít nhất Từ và Nghĩa'); return; }
    if(editing){
      Object.assign(editing, {word, meaning, meaningEn, mnemonic, ipa, pos, example, topicId, familyId, collocations});
      toast('Đã lưu thay đổi ✓');
    } else {
      DATA.vocab.push({id:uid(), word, meaning, meaningEn, mnemonic, ipa, pos, example, topicId, familyId, collocations, ease:2.5, interval:0, reps:0, due:Date.now()});
      toast('Đã thêm từ vựng ✓');
    }
    const wasEditing = !!editing;
    editVocabId = null;
    addVocabCollocations = [];
    vocabAddLoadedFor = undefined;
    resetVocabAddDraft();
    if(wasEditing){
      await saveData();
      setView('vocab');
    } else {
      // Thêm từ mới → ở lại màn này, xoá trắng form (giữ Chủ đề đang chọn) để
      // gõ từ tiếp theo luôn; bấm "← Quay lại" khi xong.
      addVocabFamilyChoice = null;
      render();
      window.scrollTo(0,0);
      setTimeout(()=>{ const el = document.getElementById('vocabWordInput'); if(el) el.focus(); }, 50);
      await saveData(); // lưu sau khi form mới đã hiện, không bắt người dùng chờ
    }
  };
  main.appendChild(saveBtn);

  wrap.appendChild(main);
  return wrap;
}

/* ---------------- modal xoá từ vựng ---------------- */
/* ---------------- modal tạo/đổi tên chủ đề từ vựng ---------------- */
function renderVocabTopicModal(){
  const overlay = document.createElement('div');
  overlay.className = 'modal-backdrop';
  overlay.onclick = (e)=>{ if(e.target===overlay){ vocabTopicModalOpen=false; editVocabTopicId=null; newVocabTopicParentId=null; render(); } };

  const editing = editVocabTopicId ? vocabTopicById(editVocabTopicId) : null;
  const title = editing ? 'Đổi tên chủ đề' : (newVocabTopicParentId ? 'Chủ đề con mới' : 'Chủ đề mới');
  const parentHint = (!editing && newVocabTopicParentId) ? vocabTopicById(newVocabTopicParentId) : null;

  const card = document.createElement('div');
  card.className = 'modal-card';
  card.innerHTML = `
    <div class="modal-title display">${title}</div>
    ${parentHint ? `<p style="color:var(--ink-faint); font-size:12px; margin:-14px 0 16px;">Trong "${escapeHtml(parentHint.name)}"</p>` : ''}
    <div class="field" style="margin-bottom:4px;">
      <label>Tên chủ đề</label>
      <input type="text" id="vocabTopicNameInput" placeholder="Ví dụ: Du lịch" value="${editing ? escapeHtml(editing.name) : ''}">
    </div>
  `;

  const btnRow = document.createElement('div');
  btnRow.style.display = 'flex';
  btnRow.style.gap = '10px';
  btnRow.style.marginTop = '22px';

  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'save-btn';
  cancelBtn.style.background = 'var(--bg-elev)';
  cancelBtn.style.color = 'var(--white)';
  cancelBtn.style.border = '1px solid var(--line)';
  cancelBtn.textContent = 'Huỷ';
  cancelBtn.onclick = ()=>{ vocabTopicModalOpen=false; editVocabTopicId=null; newVocabTopicParentId=null; render(); };

  const saveBtn = document.createElement('button');
  saveBtn.className = 'save-btn';
  saveBtn.style.background = 'var(--teal)';
  saveBtn.textContent = editing ? 'Lưu' : 'Tạo chủ đề';
  saveBtn.onclick = async ()=>{
    const name = card.querySelector('#vocabTopicNameInput').value.trim();
    if(!name){ toast('Hãy nhập tên chủ đề'); return; }
    if(editing){
      editing.name = name;
      editVocabTopicId = null;
    } else {
      const t = { id: uid(), name, parentId: newVocabTopicParentId || null };
      DATA.vocabTopics.push(t);
      addVocabTopicChoice = t.id;
      // Mở sẵn chủ đề mẹ (nếu tạo chủ đề con) để thấy ngay chủ đề vừa tạo,
      // đỡ phải tự bấm ▶ tìm lại.
      if(newVocabTopicParentId){ expandedVocabTopics.add(newVocabTopicParentId); saveExpandedVocabTopics(); }
      newVocabTopicParentId = null;
    }
    vocabTopicModalOpen = false;
    await saveData();
    toast(editing ? 'Đã lưu ✓' : 'Đã tạo chủ đề ✓');
    render();
  };

  btnRow.appendChild(cancelBtn);
  btnRow.appendChild(saveBtn);
  card.appendChild(btnRow);
  overlay.appendChild(card);

  requestAnimationFrame(()=>{
    const input = card.querySelector('#vocabTopicNameInput');
    if(input) input.focus();
    input.onkeydown = (e)=>{ if(e.key==='Enter') saveBtn.click(); };
  });

  return overlay;
}

/* ---------------- modal tạo/đổi tên/xoá họ từ ---------------- */
function renderVocabFamilyModal(){
  const overlay = document.createElement('div');
  overlay.className = 'modal-backdrop';
  overlay.onclick = (e)=>{ if(e.target===overlay){ vocabFamilyModalOpen=false; editVocabFamilyId=null; render(); } };

  const editing = editVocabFamilyId ? wordFamilyById(editVocabFamilyId) : null;
  const title = editing ? 'Đổi tên họ từ' : 'Họ từ mới';
  const members = editing ? wordsInFamily(editing.id, null) : [];

  const card = document.createElement('div');
  card.className = 'modal-card';
  card.innerHTML = `
    <div class="modal-title display">${title}</div>
    <p style="color:var(--ink-faint); font-size:12px; margin:-14px 0 16px;">Gom các dạng biến thể của cùng 1 từ gốc lại, vd: beauty — beautiful — beautifully.</p>
    <div class="field" style="margin-bottom:4px;">
      <label>Tên họ từ</label>
      <input type="text" id="vocabFamilyNameInput" placeholder="Ví dụ: beauty (đẹp)" value="${editing ? escapeHtml(editing.name) : ''}">
    </div>
    ${editing && members.length>0 ? `<p style="color:var(--ink-faint); font-size:12px; margin:10px 0 0;">${members.length} từ đang thuộc họ này.</p>` : ''}
  `;

  const btnRow = document.createElement('div');
  btnRow.style.display = 'flex';
  btnRow.style.gap = '10px';
  btnRow.style.marginTop = '22px';

  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'save-btn';
  cancelBtn.style.background = 'var(--bg-elev)';
  cancelBtn.style.color = 'var(--white)';
  cancelBtn.style.border = '1px solid var(--line)';
  cancelBtn.textContent = 'Huỷ';
  cancelBtn.onclick = ()=>{ vocabFamilyModalOpen=false; editVocabFamilyId=null; render(); };

  const saveBtn = document.createElement('button');
  saveBtn.className = 'save-btn';
  saveBtn.style.background = 'var(--teal)';
  saveBtn.textContent = editing ? 'Lưu' : 'Tạo họ từ';
  saveBtn.onclick = async ()=>{
    const name = card.querySelector('#vocabFamilyNameInput').value.trim();
    if(!name){ toast('Hãy nhập tên họ từ'); return; }
    if(editing){
      editing.name = name;
      editVocabFamilyId = null;
    } else {
      const f = { id: uid(), name };
      DATA.wordFamilies.push(f);
      addVocabFamilyChoice = f.id;
    }
    vocabFamilyModalOpen = false;
    await saveData();
    toast(editing ? 'Đã lưu ✓' : 'Đã tạo họ từ ✓');
    render();
  };

  btnRow.appendChild(cancelBtn);
  btnRow.appendChild(saveBtn);
  card.appendChild(btnRow);

  // Sửa họ từ có sẵn → cho phép xoá hẳn ngay trong modal (gỡ nhãn khỏi các
  // từ đang thuộc họ, không xoá từ) — không cần thêm màn hình/chip riêng
  // chỉ để bấm giữ xoá như chủ đề.
  if(editing){
    const delBtn = document.createElement('button');
    delBtn.className = 'save-btn';
    delBtn.style.cssText = 'margin-top:10px; background:transparent; color:var(--coral); border:1px solid var(--coral);';
    delBtn.textContent = 'Xoá họ từ này';
    delBtn.onclick = async ()=>{
      deleteWordFamily(editing.id);
      if(addVocabFamilyChoice===editing.id) addVocabFamilyChoice = null;
      vocabFamilyModalOpen = false;
      editVocabFamilyId = null;
      await saveData();
      toast('Đã xoá họ từ ✓');
      render();
    };
    card.appendChild(delBtn);
  }

  overlay.appendChild(card);

  requestAnimationFrame(()=>{
    const input = card.querySelector('#vocabFamilyNameInput');
    if(input) input.focus();
    input.onkeydown = (e)=>{ if(e.key==='Enter') saveBtn.click(); };
  });

  return overlay;
}

function renderDeleteVocabModal(){
  const w = vocabById(deleteVocabId);
  const overlay = document.createElement('div');
  overlay.className = 'modal-backdrop';
  overlay.onclick = (e)=>{ if(e.target===overlay){ deleteVocabId=null; render(); } };

  const card = document.createElement('div');
  card.className = 'modal-card';

  if(!w){ deleteVocabId = null; return overlay; }

  card.innerHTML = `
    <div class="modal-title display">Xoá từ này?</div>
    <p style="color:var(--ink-soft); font-size:14px; line-height:1.6; margin:0 0 4px;">
      Hành động này không thể hoàn tác.
    </p>
    <div style="background:var(--bg-elev); border:1px solid var(--line); border-radius:12px; padding:14px; margin-top:14px;">
      <div style="font-size:14px; font-weight:600; line-height:1.4;">${escapeHtml(w.word)}</div>
      <div style="font-size:13px; color:var(--ink-faint); margin-top:6px; line-height:1.4;">${escapeHtml(w.meaning)}</div>
    </div>
  `;

  const btnRow = document.createElement('div');
  btnRow.style.display = 'flex';
  btnRow.style.gap = '10px';
  btnRow.style.marginTop = '22px';

  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'save-btn';
  cancelBtn.style.background = 'var(--bg-elev)';
  cancelBtn.style.color = 'var(--white)';
  cancelBtn.style.border = '1px solid var(--line)';
  cancelBtn.textContent = 'Huỷ';
  cancelBtn.onclick = ()=>{ deleteVocabId=null; render(); };

  const delBtn = document.createElement('button');
  delBtn.className = 'save-btn';
  delBtn.style.background = 'var(--coral)';
  delBtn.style.color = '#3a0d13';
  delBtn.textContent = 'Xoá từ';
  delBtn.onclick = async ()=>{
    const id = deleteVocabId;
    DATA.vocab = DATA.vocab.filter(x=>x.id!==id);
    deleteVocabId = null;
    await saveData();
    toast('Đã xoá từ vựng ✓');
    render();
  };

  btnRow.appendChild(cancelBtn);
  btnRow.appendChild(delBtn);
  card.appendChild(btnRow);
  overlay.appendChild(card);
  return overlay;
}

/* ---------------- ôn tập từ vựng ---------------- */
// Học nhỏ giọt: mỗi lượt chỉ lấy ngẫu nhiên N từ trong số từ đến hạn hôm nay
// (N chỉnh ở Cài đặt: 10/20/30/50/không giới hạn). Học xong lượt thì thoát ra,
// bấm học tiếp sẽ được bốc một lượt từ khác — đỡ phải nhớ quá nhiều từ một phiên.
function vocabBatchSize(){
  const n = Number(DATA.settings && DATA.settings.vocabBatchSize);
  return Number.isFinite(n) && n>0 ? n : 20;
}
function pickVocabBatch(limit){
  const all = dueVocab();
  const n = limit > 0 ? limit : vocabBatchSize();
  if(all.length <= n) return all;
  // Fisher–Yates từng phần: chỉ xáo đúng n vị trí đầu, không xáo cả kho.
  for(let i=0; i<n; i++){
    const j = i + Math.floor(Math.random()*(all.length - i));
    const t = all[i]; all[i] = all[j]; all[j] = t;
  }
  return all.slice(0, n);
}

/* ---------------- ĐẤU TRÙM + SĂN QUÁI VẬT CỨNG ĐẦU ---------------- */
// Lớp trò chơi phủ lên phiên ôn tập từ vựng. Chấm điểm vẫn như cũ (Quên/Khó/Nhớ/Dễ,
// lịch ôn không đổi); mỗi lần chấm là 1 đòn đánh:
//  • ĐẤU TRÙM: trùm có thanh máu ≈ 2,2 × số từ trong lượt. Quên = mất 1 ❤️ (5 ❤️), trùm
//    không bị thương; Khó = -1 máu trùm; Nhớ = -2; Dễ = -3; nhớ liên tiếp (Nhớ/Dễ) tạo
//    combo, cứ 3 đòn combo thì +1 sát thương. Hạ trùm = thắng; hết ❤️ = thua.
//  • SĂN QUÁI VẬT: các từ cứng đầu 🩹 là quái vật; mỗi lần nhớ đúng đánh trúng 1 đòn,
//    đủ LEECH_RECOVER_STREAK đòn liên tiếp thì từ bị tiêu diệt (ra khỏi bộ cứng đầu).
const BATTLE_BOSSES = [
  { emoji:'🟢', name:'Slime Ngữ Pháp' }, { emoji:'👺', name:'Goblin Chính Tả' },
  { emoji:'🐉', name:'Rồng Từ Vựng' }, { emoji:'👻', name:'Bóng Ma Quên Lãng' },
  { emoji:'🗿', name:'Golem Phát Âm' }, { emoji:'🧙', name:'Phù Thủy Ngoại Ngữ' },
  { emoji:'🦑', name:'Kraken Từ Điển' }, { emoji:'🧛', name:'Ma Cà Rồng Quên Bài' }
];
const BATTLE_HEARTS = 5;
const BATTLE_WIN_BONUS_XP = 20;
const BATTLE_SLAY_BONUS_XP = 15;
let vocabBattle = null;

function newBattle(kind, queueLen){
  if(kind === 'leech') return { kind, hits:0, healed:0, slain:[], lastMsg:'', over:null, settled:false, dmg:0, bonus:0 };
  const boss = BATTLE_BOSSES[Math.floor(Math.random()*BATTLE_BOSSES.length)];
  const max = Math.max(6, Math.ceil(queueLen * 2.2));
  return { kind, emoji:boss.emoji, name:boss.name, bossMax:max, bossHp:max, hearts:BATTLE_HEARTS, heartsMax:BATTLE_HEARTS,
           combo:0, maxCombo:0, dmg:0, lastMsg:'', over:null, settled:false, bonus:0 };
}

// Gọi SAU khi từ đã được chấm (w.okStreak / w.leech đã cập nhật).
function battleOnGrade(w, quality){
  const b = vocabBattle;
  if(!b || b.over) return;
  if(b.kind === 'boss'){
    if(quality === 0){
      b.hearts = Math.max(0, b.hearts - 1);
      b.combo = 0;
      b.lastMsg = '💔 Quên! Trùm phản đòn (-1 ❤️)';
      if(b.hearts <= 0) b.over = 'lose';
    } else {
      b.combo = quality >= 2 ? b.combo + 1 : 0;
      b.maxCombo = Math.max(b.maxCombo, b.combo);
      const bonus = b.combo >= 3 ? Math.floor(b.combo / 3) : 0;
      const dmg = quality + bonus; // Khó 1, Nhớ 2, Dễ 3 (+ combo)
      b.bossHp = Math.max(0, b.bossHp - dmg);
      b.dmg += dmg;
      b.lastMsg = '💥 -' + dmg + (bonus > 0 ? ' (combo x' + b.combo + ')' : '');
      if(b.bossHp <= 0) b.over = 'win';
    }
  } else {
    if(quality >= 2){
      b.hits += 1;
      if(!w.leech){ b.slain.push(w.word); b.lastMsg = '☠️ Tiêu diệt "' + w.word + '"!'; }
      else b.lastMsg = '💥 Trúng đòn! (' + (w.okStreak||0) + '/' + LEECH_RECOVER_STREAK + ')';
    } else if(quality === 0){
      b.healed += 1;
      b.lastMsg = '👹 Quái vật hồi máu!';
    } else {
      b.lastMsg = 'Khó… quái vật vẫn đứng vững';
    }
  }
}

// Thưởng + ghi thành tích 1 lần khi trận kết thúc.
function settleBattle(){
  const b = vocabBattle;
  if(!b || b.settled) return;
  b.settled = true;
  normalizeProgress();
  const p = DATA.progress;
  if(b.kind === 'boss' && b.over === 'win'){
    b.bonus = BATTLE_WIN_BONUS_XP;
    p.bossWins = (p.bossWins||0) + 1;
  } else if(b.kind === 'leech' && b.slain.length > 0){
    b.bonus = BATTLE_SLAY_BONUS_XP * b.slain.length;
    p.monstersSlain = (p.monstersSlain||0) + b.slain.length;
  }
  if(b.bonus > 0){ p.xp += b.bonus; vocabSessionXpEarned += b.bonus; }
}

function battleResultText(){
  const b = vocabBattle;
  if(b.kind === 'leech'){
    return {
      glyph: b.slain.length ? '☠️' : '⚔️',
      title: b.slain.length ? 'Đã tiêu diệt ' + b.slain.length + ' quái vật!' : 'Xong lượt săn quái vật!',
      text: (b.slain.length ? 'Hạ được: ' + b.slain.join(', ') + '. ' : '') + 'Trúng đòn ' + b.hits + ' lần, ' + b.healed + ' lần quái vật hồi máu.' + (b.bonus ? ' +' + b.bonus + ' XP thưởng.' : '')
    };
  }
  if(b.over === 'win') return { glyph:'🏆', title:'Chiến thắng! Đã hạ ' + b.name,
    text:'Sát thương ' + b.dmg + ' · combo cao nhất ' + b.maxCombo + ' · còn ' + b.hearts + '/' + b.heartsMax + ' ❤️ · +' + b.bonus + ' XP thưởng.' };
  if(b.over === 'lose') return { glyph:'💀', title:'Thất bại…',
    text: b.name + ' còn ' + b.bossHp + '/' + b.bossMax + ' máu. Những từ vừa quên sẽ quay lại sớm — thử lại nhé!' };
  return { glyph:'🏃', title:'Hết lượt — trùm còn ' + b.bossHp + ' máu',
    text: b.name + ' chạy thoát! Bạn gây ' + b.dmg + ' sát thương, combo cao nhất ' + b.maxCombo + '. Đấu trận mới để hạ nó nhé.' };
}

function renderBattleHud(w, revCard){
  const b = vocabBattle;
  if(!b) return null;
  const d = document.createElement('div');
  d.style.cssText = 'margin:0 16px 10px; padding:10px 14px; background:var(--bg-elev); border:1px solid var(--line); border-radius:14px; font-size:13px;';
  const msg = b.lastMsg ? '<div style="margin-top:4px; font-weight:600;">' + escapeHtml(b.lastMsg) + '</div>' : '';
  if(b.kind === 'boss'){
    const pct = Math.max(0, Math.round(b.bossHp / b.bossMax * 100));
    d.innerHTML =
      '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">' +
        '<span style="font-weight:600;">' + b.emoji + ' ' + escapeHtml(b.name) + '</span>' +
        '<span title="Máu của bạn">' + '❤️'.repeat(b.hearts) + '🖤'.repeat(b.heartsMax - b.hearts) + '</span>' +
      '</div>' +
      '<div style="height:10px; border-radius:6px; background:var(--line); overflow:hidden;"><div style="height:100%; width:' + pct + '%; background:var(--coral); transition:width .3s;"></div></div>' +
      '<div style="display:flex; justify-content:space-between; margin-top:6px; color:var(--ink-faint); font-size:12px;">' +
        '<span>' + b.bossHp + '/' + b.bossMax + ' máu</span><span>' + (b.combo >= 2 ? '🔥 Combo x' + b.combo : '') + '</span>' +
      '</div>' + msg;
  } else {
    const streak = Math.min(w.okStreak || 0, LEECH_RECOVER_STREAK);
    const showName = vocabFlipped || !revCard;
    const pips = Array.from({ length: LEECH_RECOVER_STREAK }, (_, i)=> i < streak ? '💥' : '⬜').join(' ');
    d.innerHTML =
      '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">' +
        '<span style="font-weight:600;">🩹 Quái vật: ' + (showName ? escapeHtml(w.word) : '???') + '</span><span>' + pips + '</span>' +
      '</div>' +
      '<div style="margin-top:4px; color:var(--ink-faint); font-size:12px;">Nhớ đúng ' + LEECH_RECOVER_STREAK + ' lần liên tiếp để tiêu diệt (hiện ' + streak + '/' + LEECH_RECOVER_STREAK + ').</div>' + msg;
  }
  return d;
}

function pickLeechBatch(){
  const all = DATA.vocab.filter(x=>x.leech);
  const n = vocabBatchSize();
  if(all.length <= n){
    for(let i=all.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [all[i],all[j]]=[all[j],all[i]]; }
    return all;
  }
  for(let i=0; i<n; i++){
    const j = i + Math.floor(Math.random()*(all.length - i));
    const t = all[i]; all[i] = all[j]; all[j] = t;
  }
  return all.slice(0, n);
}

function startVocabReview(opts){
  vocabLeechSession = !!(opts && opts.leechOnly === true);
  vocabQuickLimit = (!vocabLeechSession && opts && opts.limit > 0) ? opts.limit : 0;
  vocabLapseSession = new Set();
  vocabSessionGraded = new Map();
  vocabCardTimer = { idx:-1, startedAt:0 };
  strictPending = new Map();
  strictLearn = { idx:-1, readyAt:0 };
  strictPenalty = { idx:-1, done:0, peek:false };
  vocabRevByIdx = {};
  vocabRevState = { idx:-1, typed:'', result:null, hint:false };
  vocabReviewQueue = vocabLeechSession ? pickLeechBatch() : pickVocabBatch(vocabQuickLimit);
  vocabBattle = null;
  if(vocabReviewQueue.length > 0){
    if(vocabLeechSession) vocabBattle = newBattle('leech', vocabReviewQueue.length);
    else if(opts && opts.battle === 'boss') vocabBattle = newBattle('boss', vocabReviewQueue.length);
  }
  vocabReviewIdx = 0;
  vocabFlipped = false;
  vocabEnShownIdx = -1;
  vocabSessionXpEarned = 0;
  vocabSessionCompletionHandled = false;
  lastSpokenVocabIdx = -1;
  vocabReviewMenuOpen = false;
  resetVocabAnswerInputState();
  setView('vocab-review');
}

/* ---------------- CHẾ ĐỘ NGHIÊM KHẮC ---------------- */
// Lỗi hay gặp khi tự ôn: nhìn từ → đọc nghĩa → bấm "Nhớ" cho qua. Đó là NHẬN RA chứ không phải NHỚ LẠI.
// Chế độ này bỏ tự chấm: phải gõ lại bằng trí nhớ, app tự chấm, và làm sai thì bị "phạt".
//  • Từ mới: xem + đọc to, chờ vài giây rồi gõ lại; vài thẻ sau bị hỏi lại (gõ).
//  • Từ đã học: hiện nghĩa tiếng Việt, GÕ từ tiếng Anh. Đúng nhanh = Dễ, đúng = Nhớ, dùng gợi ý/sai 1 chữ = Khó, sai = Quên.
//  • Sai → chép phạt (gõ từ 3 lần, lần cuối không được nhìn), rồi bị hỏi lại sau 3 thẻ,
//    và cuối buổi lại hỏi nữa: phải đúng 2 lần liên tiếp mới được qua.
const STRICT_PENALTY_COPIES = 3;
const STRICT_LEARN_SECONDS = 4;
const STRICT_RETEST_GAP = 3;
let strictPending = new Map();                      // id từ → số lần đúng còn cần để được qua
let strictLearn = { idx:-1, readyAt:0 };
let strictPenalty = { idx:-1, done:0, peek:false };

function getStrictPenalty(){
  if(strictPenalty.idx !== vocabReviewIdx) strictPenalty = { idx:vocabReviewIdx, done:0, peek:false };
  return strictPenalty;
}
function strictQuality(rs, w){
  if(rs.result === 'ok'){
    const elapsed = Date.now() - (rs.startedAt || Date.now());
    return elapsed <= 2500 + 350 * String(w.word).length ? 3 : 2; // gõ đúng thật nhanh = Dễ
  }
  if(rs.result === 'ok-hint' || rs.result === 'close') return 1;
  return 0;
}
function strictGrade(w, rs){
  const q = strictQuality(rs, w);
  rs.quality = q;
  applyVocabGrade(w, q, { noAdvance:true });
  if(q === 0){
    strictPending.set(w.id, 2);
  } else if(rs.result === 'ok' && strictPending.has(w.id)){
    const n = strictPending.get(w.id) - 1;
    if(n <= 0) strictPending.delete(w.id); else strictPending.set(w.id, n);
  }
}
function strictInsertRetest(w, gap){
  const pos = Math.min(vocabReviewQueue.length, vocabReviewIdx + 1 + gap);
  vocabReviewQueue.splice(pos, 0, w);
}
// Ô gõ + nút Kiểm tra dùng chung cho thẻ từ mới và chép phạt.
function strictInputBox(placeholder, onCheck){
  const box = document.createElement('div');
  box.style.cssText = 'display:flex; flex-direction:column; gap:10px; margin-top:12px;';
  box.innerHTML = '<input type="text" class="strict-input" placeholder="' + placeholder + '" autocomplete="off" autocapitalize="off" spellcheck="false" style="width:100%; box-sizing:border-box; padding:14px; font-size:18px; border:1px solid var(--line); border-radius:12px; background:var(--bg); color:var(--ink);">' +
    '<button type="button" class="reveal-btn" style="margin:0;">Kiểm tra</button>';
  const inp = box.querySelector('input');
  const go = ()=>{ const v = inp.value; if(!v.trim()){ toast('Hãy gõ từ tiếng Anh'); return; } onCheck(v); };
  inp.onkeydown = (e)=>{ if(e.key === 'Enter') go(); };
  box.querySelector('button').onclick = go;
  requestAnimationFrame(()=>{ try{ inp.focus(); }catch(e){ /* bỏ qua */ } });
  return box;
}

function renderStrictLearn(w){
  if(strictLearn.idx !== vocabReviewIdx) strictLearn = { idx:vocabReviewIdx, readyAt: Date.now() + STRICT_LEARN_SECONDS * 1000 };
  const left = Math.max(0, Math.ceil((strictLearn.readyAt - Date.now()) / 1000));
  const root = document.createElement('div');
  root.style.cssText = 'padding:0 16px 24px;';
  const sub = [w.ipa, w.pos].filter(Boolean).join('  ·  ');
  const card = document.createElement('div');
  card.style.cssText = 'background:var(--bg-elev); border:1px solid var(--line); border-radius:16px; padding:22px 18px; text-align:center;';
  card.innerHTML =
    '<div style="font-size:12.5px; color:var(--ink-faint); margin-bottom:10px;">🔒 Từ mới — đọc to từ này 3 lần</div>' +
    '<div style="font-size:30px; font-weight:700;">' + escapeHtml(w.word) + '</div>' +
    (sub ? '<div style="color:var(--ink-faint); margin-top:4px;">' + escapeHtml(sub) + '</div>' : '') +
    '<button type="button" class="chip" style="margin:12px auto 0;">🔊 Nghe</button>' +
    '<hr class="answer-divider">' +
    '<div style="font-size:18px;">' + escapeHtml(w.meaning) + '</div>' +
    (w.meaningEn ? '<div style="margin-top:8px; font-size:13.5px; color:var(--ink-faint);">🇬🇧 ' + escapeHtml(w.meaningEn) + '</div>' : '') +
    (w.example ? '<div style="margin-top:10px; font-size:13.5px; font-style:italic; color:var(--ink-faint);">' + escapeHtml(w.example) + '</div>' : '') +
    (w.mnemonic ? '<div style="margin-top:10px; font-size:13px;">💡 ' + escapeHtml(w.mnemonic) + '</div>' : '');
  card.querySelector('button').onclick = ()=> speakWord(w.word);
  root.appendChild(card);
  if(left > 0){
    const wait = document.createElement('div');
    wait.style.cssText = 'text-align:center; margin-top:14px; font-weight:600;';
    wait.textContent = '⏳ Nhìn kỹ và đọc to… còn ' + left + ' giây';
    root.appendChild(wait);
    setTimeout(()=>{ if(VIEW === 'vocab-review' && strictLearn.idx === vocabReviewIdx) render(); }, 1000);
  } else {
    root.appendChild(strictInputBox('Gõ lại từ vừa đọc', (val)=>{
      if(normalizeRevAnswer(val) !== normalizeRevAnswer(w.word)){ toast('Chưa đúng — nhìn lại rồi gõ cho chính xác'); return; }
      strictPending.set(w.id, 1);                      // vài thẻ sau sẽ bị hỏi lại
      applyVocabGrade(w, 1, { noAdvance:true });       // lần đầu thấy từ: tính là "Khó" (≈5 phút)
      strictInsertRetest(w, STRICT_RETEST_GAP + 1);
      advanceVocabCard();
    }));
  }
  return root;
}

function renderStrictPenalty(w){
  const pen = getStrictPenalty();
  const box = document.createElement('div');
  box.style.cssText = 'margin:0 16px 14px; padding:14px 16px; background:var(--bg-elev); border:2px solid var(--coral); border-radius:14px;';
  if(pen.done >= STRICT_PENALTY_COPIES){
    box.innerHTML = '<div style="font-weight:600; margin-bottom:6px;">✅ Xong chép phạt!</div><div style="font-size:13px; color:var(--ink-faint); margin-bottom:10px;">Từ này sẽ quay lại sau ' + STRICT_RETEST_GAP + ' thẻ nữa để kiểm tra lại — nhớ lần này nhé.</div>';
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'reveal-btn'; b.style.margin = '0'; b.textContent = 'Tiếp tục';
    b.onclick = ()=>{ strictInsertRetest(w, STRICT_RETEST_GAP); advanceVocabCard(); };
    box.appendChild(b);
    return box;
  }
  const last = pen.done === STRICT_PENALTY_COPIES - 1;
  const hidden = last && !pen.peek;
  box.innerHTML = '<div style="font-weight:600;">✍️ Chép phạt ' + (pen.done + 1) + '/' + STRICT_PENALTY_COPIES + '</div>' +
    '<div style="margin-top:6px;">' + (hidden
      ? 'Lần cuối: gõ <b>KHÔNG nhìn</b> từ có nghĩa “' + escapeHtml(w.meaning) + '”'
      : 'Gõ lại từ: <b style="font-size:20px;">' + escapeHtml(w.word) + '</b>') + '</div>';
  box.appendChild(strictInputBox('Gõ từ tiếng Anh', (val)=>{
    if(normalizeRevAnswer(val) === normalizeRevAnswer(w.word)){ pen.done += 1; pen.peek = false; render(); return; }
    if(hidden){ pen.peek = true; toast('Chưa đúng — nhìn lại từ rồi gõ'); render(); }
    else toast('Chưa đúng — gõ lại cho thật chính xác');
  }));
  return box;
}

// Chấm điểm + sang thẻ tiếp (tách ra khỏi nút chấm để chế độ nghiêm khắc tự gọi được).
function applyVocabGrade(w, quality, opts){
  const wasFirstTime = !w.firstSeen;
  if(!w.firstSeen) w.firstSeen = Date.now();
  if(quality===0){
    if(!vocabLapseSession.has(w.id)){
      vocabLapseSession.add(w.id);
      w.lapses = (w.lapses||0) + 1;
      if(!w.leech && w.lapses >= LEECH_THRESHOLD){
        w.leech = true;
        toast('🩹 "' + w.word + '" là từ cứng đầu — đã đưa vào bộ Từ cứng đầu');
      }
    }
    w.okStreak = 0;
  } else if(quality>=2){
    w.okStreak = (w.okStreak||0) + 1;
    if(w.leech && w.okStreak >= LEECH_RECOVER_STREAK){
      w.leech = false; w.lapses = 0; w.okStreak = 0;
      toast('🎉 "' + w.word + '" đã ra khỏi bộ Từ cứng đầu');
    }
  }
  const goalNow = vocabGoal();
  const wasCountedToday = w.lastReview !== undefined && w.lastReview >= startOfTodayMs();
  gradeVocab(w, quality);
  vocabSessionGraded.set(w.id, w);
  recordXpAndStreak(quality);
  recordVocabLog(quality, wasFirstTime);
  if(goalNow > 0 && !wasCountedToday && vocabReviewedToday() >= goalNow && markVocabGoalHit()){
    toast('🎯 Đạt mục tiêu hôm nay! (' + goalNow + ' từ)');
  }
  vocabSessionXpEarned += (XP_PER_GRADE[quality] || 0);
  battleOnGrade(w, quality);
  saveDataSoon();
  if(!(opts && opts.noAdvance)) advanceVocabCard();
}
function advanceVocabCard(){
  if(vocabBattle && vocabBattle.over) vocabReviewIdx = vocabReviewQueue.length; // trận kết thúc sớm (thắng/thua)
  else vocabReviewIdx += 1;
  vocabFlipped = false;
  resetVocabAnswerInputState();
  render();
}

// ĐỒNG HỒ ĐẾM NGƯỢC (chế độ Lật thẻ): mỗi thẻ có N giây để THỬ NHỚ LẠI. Hết giờ app TỰ hiện nghĩa
// + bảng Quên/Khó/Nhớ/Dễ; nút "Hiện nghĩa" bị khoá trong lúc đếm (trừ khi bật "cho bấm sớm") nên không
// thể bấm lướt qua liên tục. 0 giây = tắt đồng hồ.
let vocabCardTimer = { idx:-1, startedAt:0 };
let vocabTimerHandle = null, vocabTimerTick = null;
function vocabTimerSeconds(){
  const n = Number(DATA.settings && DATA.settings.vocabTimer);
  return Number.isFinite(n) && n >= 0 ? n : 15;
}

function renderVocabReview(){
  const wrap = document.createElement('div');
  wrap.className = 'review-wrap';

  // Hết hàng đợi: những từ vừa chấm trong phiên này mà đã/sắp đến hạn học lại
  // (bậc thang phút: Quên 1p, Khó 5p…) → quay lại ngay (đến hạn trong ≤2 phút).
  // Từ còn xa hạn thì để lần sau (vẫn tính vào số từ đến hạn khi tới giờ).
  if(vocabReviewQueue.length>0 && vocabReviewIdx >= vocabReviewQueue.length && !(vocabBattle && vocabBattle.over)){
    const soon = Date.now() + 120000;
    const again = Array.from(vocabSessionGraded.values())
      .filter(x=>typeof x.learnStep === 'number' && x.due <= soon)
      .sort((x,y)=>x.due-y.due);
    if(vocabReviewInputMode === 'strict' && strictPending.size > 0){
      // Nghiêm khắc: từ nào chưa đúng đủ số lần liên tiếp thì bị hỏi lại, chưa được kết thúc buổi.
      const have = new Set(again.map(x=>x.id));
      strictPending.forEach((n, id)=>{ const x = vocabSessionGraded.get(id); if(x && !have.has(id)) again.push(x); });
    }
    if(again.length) vocabReviewQueue.push(...again);
  }

  if(vocabReviewQueue.length===0 || vocabReviewIdx >= vocabReviewQueue.length){
    if(vocabBattle) settleBattle();
    if(vocabReviewQueue.length>0 && !vocabSessionCompletionHandled){
      vocabSessionCompletionHandled = true;
      saveData();
    }
    const p = DATA.progress;
    const lvl = computeLevel(p.xp);
    const moreLeft = (vocabReviewQueue.length>0 && !vocabLeechSession) ? dueVocab().length : 0;
    const bt = vocabBattle ? battleResultText() : null;
    wrap.innerHTML = `<div class="review-done">
      <div class="glyph">${bt ? bt.glyph : (vocabLeechSession ? '🩹' : (moreLeft>0 ? '🎯' : '🎉'))}</div>
      <h2 class="display">${bt ? bt.title : vocabLeechSession ? 'Xong lượt Từ cứng đầu!' : (moreLeft>0 ? (vocabQuickLimit ? '⚡ Xong ' + vocabQuickLimit + ' từ nhanh!' : 'Xong lượt này rồi!') : 'Xong hết rồi!')}</h2>
      <p>${bt ? bt.text : vocabLeechSession ? 'Từ nào nhớ liên tiếp ' + LEECH_RECOVER_STREAK + ' lần sẽ tự ra khỏi bộ này. Cố lên!' : moreLeft>0 ? `Hôm nay còn ${moreLeft} từ cần học. Nghỉ một chút rồi học tiếp lượt mới nhé.` : 'Bạn đã ôn hết từ vựng đến hạn. Quay lại vào ngày mai nhé.'}</p>
      ${vocabReviewQueue.length>0 ? `
      <div class="session-recap">
        <div class="session-recap-item"><span class="srv">+${vocabSessionXpEarned}</span><span class="srl">XP</span></div>
        <div class="session-recap-item"><span class="srv">🔥 ${p.streak}</span><span class="srl">ngày liên tục</span></div>
        <div class="session-recap-item"><span class="srv">Lv.${lvl.level}</span><span class="srl">${lvl.xpIntoLevel}/${lvl.xpForThisLevel} XP</span></div>
      </div>` : ''}
    </div>`;
    const btn = document.createElement('button');
    btn.className = 'hero-btn'; btn.style.maxWidth = '260px'; btn.textContent = 'Về Từ vựng Anh';
    btn.onclick = ()=> setView('vocab');
    const doneBox = wrap.querySelector('.review-done');
    {
      const vd = vocabStats();
      if(vd.hidden > 0 && !vocabLeechSession){
        const cn = document.createElement('div');
        cn.style.cssText = 'font-size:13.5px; margin:8px 0 12px; color:var(--ink-faint);';
        cn.textContent = '📅 Hôm nay đã đủ ' + vd.cap + ' từ. Còn ' + vd.hidden + ' từ quá hạn sẽ được giao dần các ngày sau. Muốn ôn thêm thì tăng mức ở Cài đặt.';
        doneBox.appendChild(cn);
      }
    }
    const goalN = vocabGoal();
    if(goalN > 0){
      const doneN = vocabReviewedToday();
      const gl = document.createElement('div');
      gl.style.cssText = 'font-size:14px; margin:10px 0 14px;';
      gl.textContent = doneN >= goalN ? '🎯 Đã đạt mục tiêu hôm nay: ' + doneN + '/' + goalN + ' từ' : '🎯 Mục tiêu hôm nay: ' + doneN + '/' + goalN + ' từ';
      doneBox.appendChild(gl);
    }
    if(vocabBattle && vocabBattle.kind === 'boss' && dueVocab().length > 0){
      const bossBtn = document.createElement('button');
      bossBtn.className = 'hero-btn'; bossBtn.style.maxWidth = '260px'; bossBtn.style.marginBottom = '10px';
      bossBtn.textContent = '⚔️ Đấu trùm mới';
      bossBtn.onclick = ()=> startVocabReview({ battle:'boss' });
      doneBox.appendChild(bossBtn);
    }
    if(moreLeft>0){
      const nextBtn = document.createElement('button');
      nextBtn.className = 'hero-btn'; nextBtn.style.maxWidth = '260px';
      nextBtn.textContent = vocabQuickLimit ? '⚡ Ôn nhanh thêm ' + Math.min(vocabQuickLimit, moreLeft) + ' từ →' : 'Học lượt tiếp (' + Math.min(vocabBatchSize(), moreLeft) + ' từ) →';
      const quickAgain = vocabQuickLimit;
      nextBtn.onclick = ()=> startVocabReview(quickAgain ? { limit: quickAgain } : undefined);
      doneBox.appendChild(nextBtn);
      btn.style.marginTop = '10px';
      btn.style.opacity = '0.85';
    }
    doneBox.appendChild(btn);
    return wrap;
  }

  const w = vocabReviewQueue[vocabReviewIdx];
  const remaining = vocabReviewQueue.slice(vocabReviewIdx);

  // Sang từ mới (không phải render lại do lật thẻ/chấm điểm) → tự đọc từ
  // đó lên nếu Cài đặt đang bật tự động phát âm.
  const revCard = isReverseCard(w);
  if(lastSpokenVocabIdx !== vocabReviewIdx){
    lastSpokenVocabIdx = vocabReviewIdx;
    // Chế độ "Nghe – gõ chính tả" thì LUÔN đọc từ khi sang từ mới, bất kể
    // Cài đặt tự động phát âm đang bật/tắt — vì nghe là bắt buộc để làm
    // được bài, không phải tính năng hỗ trợ thêm như các chế độ khác.
    if(!revCard && (DATA.settings.autoSpeakVocab || vocabReviewInputMode==='dictation')) speakWord(w.word);
  }

  const topbar = document.createElement('div');
  topbar.className = 'review-topbar';
  topbar.innerHTML = `
    <button class="review-icon-btn review-back" aria-label="Đóng">←</button>
    <div class="review-counters"><span class="rc rc-blue active">${remaining.length}</span></div>
    <div style="display:flex;">
      <button class="review-icon-btn review-menu-btn" aria-label="Thêm">⋮</button>
    </div>
  `;
  topbar.querySelector('.review-back').onclick = ()=> setView('vocab');
  topbar.querySelector('.review-menu-btn').onclick = (e)=>{ e.stopPropagation(); vocabReviewMenuOpen = !vocabReviewMenuOpen; render(); };
  wrap.appendChild(topbar);

  if(vocabReviewMenuOpen){
    const menu = document.createElement('div');
    menu.className = 'review-menu';
    const modes = [
      {id:'flip', icon:'🔄', label:'Lật thẻ'},
      {id:'quiz', icon:'🧠', label:'Trắc nghiệm nhanh'},
      {id:'dictation', icon:'🎧', label:'Nghe – gõ chính tả'},
      {id:'reverse', icon:'🔁', label:'Nghĩa → Từ (gõ lại)'},
      {id:'speak', icon:'🎤', label:'Luyện nói'},
      {id:'strict', icon:'🔒', label:'Nghiêm khắc (gõ lại, có phạt)'},
    ];
    menu.innerHTML = modes.map(m=>
      `<button class="review-menu-item" data-mode="${m.id}">${m.icon} ${m.label} ${vocabReviewInputMode===m.id?'✓':''}</button>`
    ).join('');
    menu.querySelectorAll('[data-mode]').forEach(btn=>{
      btn.onclick = ()=>{
        if(btn.dataset.mode==='speak' && !speechRecognitionCtor()){ toast('Trình duyệt này không hỗ trợ nhận diện giọng nói — nên dùng Chrome'); return; }
        setVocabReviewInputMode(btn.dataset.mode);
        vocabReviewMenuOpen = false;
        vocabFlipped = false;
        resetVocabAnswerInputState();
        render();
      };
    });
    wrap.appendChild(menu);
    setTimeout(()=>{
      document.addEventListener('click', function closeOnce(e){
        if(!menu.contains(e.target)){ vocabReviewMenuOpen=false; render(); }
        document.removeEventListener('click', closeOnce);
      }, {once:true});
    }, 0);
  }

  const hud = renderBattleHud(w, revCard);
  if(hud) wrap.appendChild(hud);

  if(vocabReviewInputMode === 'strict' && !vocabSeen(w)){
    wrap.appendChild(renderStrictLearn(w));
    return wrap;
  }

  // ---- đồng hồ đếm ngược (chỉ chế độ Lật thẻ, thẻ chưa lật) ----
  clearTimeout(vocabTimerHandle);
  clearInterval(vocabTimerTick);
  const timerSecs = vocabTimerSeconds();
  // Từ mới (chưa học lần nào) không có gì để "nhớ lại" nên không đếm ngược.
  const timerActive = timerSecs > 0 && vocabReviewInputMode === 'flip' && !revCard && !vocabFlipped && vocabSeen(w);
  const timerLocked = timerActive && !(DATA.settings && DATA.settings.vocabTimerEarly);
  let timerLeft = 0;
  if(timerActive){
    if(vocabCardTimer.idx !== vocabReviewIdx) vocabCardTimer = { idx: vocabReviewIdx, startedAt: Date.now() };
    const totalMs = timerSecs * 1000;
    const remainMs = totalMs - (Date.now() - vocabCardTimer.startedAt);
    if(remainMs <= 0){
      vocabFlipped = true; // đã hết giờ (vd quay lại app sau một lúc) → hiện luôn
    } else {
      timerLeft = Math.ceil(remainMs / 1000);
      const bar = document.createElement('div');
      bar.style.cssText = 'margin:0 16px 10px; display:flex; align-items:center; gap:10px;';
      bar.innerHTML = '<span class="vocab-timer-label" style="font-size:13px; font-weight:600; min-width:48px;">⏱ ' + timerLeft + 's</span>' +
        '<div style="flex:1; height:8px; border-radius:6px; background:var(--line); overflow:hidden;"><div class="vocab-timer-fill" style="height:100%; width:' + Math.max(0, Math.round(remainMs / totalMs * 100)) + '%; background:' + (timerLeft <= 5 ? 'var(--coral)' : 'var(--teal)') + ';"></div></div>';
      wrap.appendChild(bar);
      const fill = bar.querySelector('.vocab-timer-fill');
      setTimeout(()=>{ if(fill){ fill.style.transition = 'width ' + remainMs + 'ms linear, background .3s'; fill.style.width = '0%'; } }, 30);
      const idxNow = vocabReviewIdx;
      vocabTimerHandle = setTimeout(()=>{
        if(VIEW === 'vocab-review' && vocabReviewIdx === idxNow && !vocabFlipped){ vocabFlipped = true; render(); } // hết giờ → tự hiện nghĩa + bảng chấm
      }, remainMs + 30);
      vocabTimerTick = setInterval(()=>{
        if(VIEW !== 'vocab-review'){ clearInterval(vocabTimerTick); return; }
        const left = Math.max(0, Math.ceil((vocabCardTimer.startedAt + totalMs - Date.now()) / 1000));
        const lab = bar.querySelector('.vocab-timer-label');
        if(lab) lab.textContent = '⏱ ' + left + 's';
        if(left <= 5 && fill) fill.style.background = 'var(--coral)';
        document.querySelectorAll('[data-timer-btn]').forEach(b=>{ b.textContent = b.dataset.timerBtn + ' (' + left + 's)'; });
      }, 250);
    }
  }

  const stage = document.createElement('div');
  stage.className = 'card-stage';
  const fc = document.createElement('div');
  fc.className = 'flashcard flashcard-plain';
  const subInfo = [w.ipa, w.pos].filter(Boolean).join('  ·  ');
  // Chế độ "Nghe – gõ chính tả" khi CHƯA chấm: giấu cả chữ viết lẫn IPA/từ
  // loại (đều là gợi ý chính tả), chỉ để nút loa to để nghe (lại) — đúng
  // bản chất bài tập là nghe rồi tự gõ, không được nhìn thấy chữ trước.
  const isDictationBlind = vocabReviewInputMode==='dictation' && !vocabFlipped;
  if(revCard && !vocabFlipped){
    const rs = getRevState();
    const masked = maskWordInText(w.example, w.word);
    fc.innerHTML = `
      <div class="side-label">🔁 Nhớ lại từ tiếng Anh${w.pos ? '  ·  ' + escapeHtml(w.pos) : ''}</div>
      <div class="content" style="display:flex; align-items:center; justify-content:center; text-align:center;">
        <span>${escapeHtml(w.meaning)}</span>
      </div>
      ${rs.hint && w.meaningEn ? `<hr class="answer-divider"><div class="answer" style="font-size:0.85em;"><span style="font-size:0.75em; opacity:0.7; display:block; margin-bottom:4px;">🇬🇧 Gợi ý nghĩa tiếng Anh</span>${escapeHtml(w.meaningEn)}</div>` : ''}
      ${rs.hint ? `<div style="text-align:center; font-size:1.1em; letter-spacing:0.12em; margin-top:10px;">${escapeHtml(revHintPattern(w.word))}</div>` : ''}
      ${masked ? `<div style="font-style:italic; font-size:0.85em; opacity:0.85; margin-top:10px; text-align:center;">${escapeHtml(masked)}</div>` : ''}
    `;
  } else if(isDictationBlind){
    fc.innerHTML = `
      <div class="side-label">🎧 Nghe và gõ lại từ</div>
      <div class="content" style="display:flex; align-items:center; justify-content:center;">
        <button class="vocab-speak-btn dictation-speak-btn" aria-label="Nghe từ" style="font-size:1em; line-height:1; border:none; background:var(--bg-elev); color:inherit; width:2.6em; height:2.6em; border-radius:50%; cursor:pointer;">🔊</button>
      </div>
    `;
    fc.querySelector('.dictation-speak-btn').onclick = (e)=>{ e.stopPropagation(); speakWord(w.word); };
  } else {
    fc.innerHTML = `
      ${subInfo ? `<div class="side-label">${escapeHtml(subInfo)}</div>` : ''}
      <div class="content" style="display:flex; align-items:center; justify-content:center; gap:10px; flex-wrap:wrap;">
        <span>${escapeHtml(w.word)}</span>
        <button class="vocab-speak-btn" aria-label="Phát âm" style="font-size:0.55em; line-height:1; border:none; background:var(--bg-elev); color:inherit; width:1.7em; height:1.7em; border-radius:50%; cursor:pointer; flex-shrink:0;">🔊</button>
      </div>
      ${(w.meaningEn && (vocabFlipped || ((vocabReviewInputMode==='flip' || vocabReviewInputMode==='reverse') && vocabEnShownIdx===vocabReviewIdx))) ? `<hr class="answer-divider"><div class="answer" style="font-size:0.85em;"><span style="font-size:0.75em; opacity:0.7; display:block; margin-bottom:4px;">🇬🇧 Nghĩa tiếng Anh</span>${escapeHtml(w.meaningEn)}</div>` : ''}
      ${vocabFlipped ? `<hr class="answer-divider"><div class="answer">${escapeHtml(w.meaning)}${w.example ? `<br><br><span style="font-style:italic; font-size:0.9em; opacity:0.85;">${escapeHtml(w.example)}</span>` : ''}</div>` : ''}
    `;
    fc.querySelector('.vocab-speak-btn').onclick = (e)=>{ e.stopPropagation(); speakWord(w.word); };
  }
  stage.appendChild(fc);

  wrap.appendChild(stage);

  // Lật thẻ xong và từ này có collocation đã lưu → hiện ngay dưới thẻ, để
  // nhớ từ luôn đi kèm nhớ cả cụm hay dùng với nó (rất sát dạng bài
  // collocation trong đề thi THPT), không cần mở lại màn Sửa mới thấy.
  if(vocabFlipped && w.collocations && w.collocations.length>0){
    const colloBox = document.createElement('div');
    colloBox.style.cssText = 'flex-shrink:0; background:var(--bg-elev); border:1px solid var(--line); border-radius:14px; padding:14px 16px; margin:0 16px 16px; max-height:30vh; overflow-y:auto;';
    colloBox.innerHTML = `<div style="font-size:12px; color:var(--teal); font-weight:600; margin-bottom:8px;">🔗 Cụm từ hay đi kèm</div>` +
      w.collocations.map(c=>`
        <div style="display:flex; align-items:baseline; gap:8px; padding:6px 0; border-top:1px solid var(--line);">
          <span style="font-weight:600;">${escapeHtml(c.phrase)}</span>
          ${c.meaning ? `<span style="font-size:13px; color:var(--ink-faint); margin-left:auto; text-align:right;">${escapeHtml(c.meaning)}</span>` : ''}
        </div>
      `).join('');
    wrap.appendChild(colloBox);
  }

  // Lật thẻ xong và từ này thuộc 1 họ từ có từ khác → hiện luôn cả họ ngay
  // dưới thẻ, để "học 1 lần thấy cả họ từ" thay vì phải mở từng thẻ riêng.
  // Nằm ngoài .card-stage (là flex row canh giữa 1 thẻ) và gắn thẳng vào
  // .review-wrap (flex column) để xếp thành 1 khối riêng bên dưới thẻ,
  // không bị co kéo ngang cùng hàng với flashcard.
  if(vocabFlipped && w.familyId){
    const family = wordFamilyById(w.familyId);
    const siblings = wordsInFamily(w.familyId, w.id);
    if(family && siblings.length>0){
      const famBox = document.createElement('div');
      famBox.style.cssText = 'flex-shrink:0; background:var(--bg-elev); border:1px solid var(--line); border-radius:14px; padding:14px 16px; margin:0 16px 16px; max-height:38vh; overflow-y:auto;';
      famBox.innerHTML = `<div style="font-size:12px; color:var(--teal); font-weight:600; margin-bottom:8px;">👪 Cùng họ từ "${escapeHtml(family.name)}"</div>` +
        siblings.map(s=>`
          <div class="fam-sib-row" data-id="${s.id}" style="display:flex; align-items:baseline; gap:8px; padding:6px 0; border-top:1px solid var(--line);">
            <span style="font-weight:600;">${escapeHtml(s.word)}</span>
            ${s.pos ? `<span style="font-size:11px; color:var(--ink-faint);">${escapeHtml(s.pos)}</span>` : ''}
            <span style="font-size:13px; color:var(--ink-faint); margin-left:auto; text-align:right;">${escapeHtml(s.meaning)}</span>
          </div>
        `).join('');
      famBox.querySelectorAll('.fam-sib-row').forEach(row=>{
        row.style.cursor = 'pointer';
        row.onclick = ()=>{ const sib = vocabById(row.dataset.id); if(sib) speakWord(sib.word); };
      });
      wrap.appendChild(famBox);
    }
  }

  if(!vocabFlipped){
    if(revCard){
      const rs = getRevState();
      const reveal = (result)=>{
        const inp = document.getElementById('vocabRevInput');
        if(inp) rs.typed = inp.value;
        rs.result = result;
        if(vocabReviewInputMode === 'strict' && !rs.graded){ rs.graded = true; strictGrade(w, rs); } // tự chấm, không cho tự khai
        vocabFlipped = true;
        if(DATA.settings.autoSpeakVocab) speakWord(w.word);
        render();
      };
      const check = ()=>{
        const inp = document.getElementById('vocabRevInput');
        const val = inp ? inp.value : '';
        if(!val.trim()){ toast('Hãy gõ từ tiếng Anh, hoặc bấm "Hiện từ"'); return; }
        rs.typed = val;
        const ok = normalizeRevAnswer(val) === normalizeRevAnswer(w.word);
        let res = ok ? (rs.hint ? 'ok-hint' : 'ok') : 'wrong';
        if(!ok && vocabReviewInputMode === 'strict' && String(w.word).length >= 6 && levenshtein(normalizeRevAnswer(val), normalizeRevAnswer(w.word)) <= 1) res = 'close';
        reveal(res);
      };
      const box = document.createElement('div');
      box.className = 'type-answer-box';
      box.innerHTML = `
        <input type="text" id="vocabRevInput" class="type-answer-input" placeholder="Gõ từ tiếng Anh..." autocomplete="off" autocapitalize="off" spellcheck="false">
        <button class="reveal-btn vocab-rev-check">Kiểm tra</button>
      `;
      const revInput = box.querySelector('#vocabRevInput');
      revInput.value = rs.typed || '';
      revInput.onkeydown = (e)=>{ if(e.key==='Enter') check(); };
      box.querySelector('.vocab-rev-check').onclick = check;
      wrap.appendChild(box);
      const sub = document.createElement('div');
      sub.style.cssText = 'display:flex; gap:10px; justify-content:center; margin:0 16px 16px;';
      if(!rs.hint){
        const hintBtn = document.createElement('button');
        hintBtn.type = 'button'; hintBtn.className = 'chip'; hintBtn.textContent = '💡 Gợi ý';
        hintBtn.onclick = ()=>{ const inp = document.getElementById('vocabRevInput'); if(inp) rs.typed = inp.value; rs.hint = true; render(); };
        sub.appendChild(hintBtn);
      }
      const giveUp = document.createElement('button');
      giveUp.type = 'button'; giveUp.className = 'chip'; giveUp.textContent = 'Hiện từ';
      giveUp.onclick = ()=> reveal('gaveup');
      sub.appendChild(giveUp);
      wrap.appendChild(sub);
      requestAnimationFrame(()=>{ const el = document.getElementById('vocabRevInput'); if(el) el.focus(); });
    } else if(vocabReviewInputMode==='speak'){
      const sp = getSpeakState();
      if(!speechRecognitionCtor()){
        const note = document.createElement('p');
        note.style.cssText = 'text-align:center; color:var(--ink-faint); font-size:12.5px; margin:0 16px 10px;';
        note.textContent = 'Thiết bị/trình duyệt này không hỗ trợ nhận diện giọng nói (nên dùng Chrome) — hiện nghĩa như bình thường nhé.';
        wrap.appendChild(note);
      } else {
        if(sp.lastWrong){
          const fb = document.createElement('div');
          fb.className = 'type-feedback wrong';
          fb.textContent = 'Mình nghe được: "' + sp.heard + '" — thử đọc lại hoặc xem nghĩa';
          wrap.appendChild(fb);
        }
        const micBtn = document.createElement('button');
        micBtn.className = 'reveal-btn';
        micBtn.disabled = sp.status === 'listening';
        micBtn.textContent = sp.status === 'listening' ? '🎧 Đang nghe… hãy đọc to từ này' : (sp.tries > 0 ? '🎤 Thử đọc lại' : '🎤 Bấm và đọc to từ này');
        micBtn.onclick = ()=> listenForWord(w);
        micBtn.style.marginBottom = '10px';
        wrap.appendChild(micBtn);
      }
      const showBtn = document.createElement('button');
      showBtn.className = 'reveal-btn';
      showBtn.textContent = 'Hiện nghĩa';
      showBtn.style.cssText = 'background:var(--bg-elev); color:var(--ink); box-shadow:none; border:1px solid var(--line);';
      showBtn.onclick = ()=>{ try{ if(_speakRec) _speakRec.abort(); }catch(e){ /* bỏ qua */ } vocabFlipped = true; render(); };
      wrap.appendChild(showBtn);
    } else if(vocabReviewInputMode==='quiz'){
      if(quizVocabCurrentWordId !== w.id){
        quizVocabCurrentChoices = buildVocabQuizChoices(w);
        quizVocabCurrentWordId = w.id;
        quizVocabSelectedChoice = null;
      }
      if(quizVocabCurrentChoices.length < 2){
        const note = document.createElement('p');
        note.style.cssText = 'text-align:center; color:var(--ink-faint); font-size:12.5px; margin:0 16px 10px;';
        note.textContent = 'Chưa đủ từ khác để ra trắc nghiệm — hiện nghĩa như bình thường nhé.';
        wrap.appendChild(note);
        const revealBtn = document.createElement('button');
        revealBtn.className = 'reveal-btn';
        revealBtn.textContent = 'Hiện nghĩa';
        revealBtn.onclick = ()=>{ vocabFlipped = true; render(); };
        wrap.appendChild(revealBtn);
      } else {
        const choicesEl = document.createElement('div');
        choicesEl.className = 'quiz-choices';
        quizVocabCurrentChoices.forEach(choice=>{
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'quiz-choice';
          btn.innerHTML = escapeHtml(choice);
          btn.onclick = ()=> selectVocabQuizChoice(choice);
          choicesEl.appendChild(btn);
        });
        wrap.appendChild(choicesEl);
      }
    } else if(vocabReviewInputMode==='dictation'){
      const box = document.createElement('div');
      box.className = 'type-answer-box';
      box.innerHTML = `
        <input type="text" id="vocabDictationInput" class="type-answer-input" placeholder="Gõ từ bạn nghe được..." autocomplete="off" autocapitalize="off" spellcheck="false">
        <button class="reveal-btn vocab-dictation-check">Kiểm tra</button>
      `;
      box.querySelector('.vocab-dictation-check').onclick = ()=> checkVocabDictation();
      box.querySelector('#vocabDictationInput').onkeydown = (e)=>{ if(e.key==='Enter') checkVocabDictation(); };
      wrap.appendChild(box);
      requestAnimationFrame(()=>{ const el = document.getElementById('vocabDictationInput'); if(el) el.focus(); });
    } else if(w.meaningEn){
      // Từ có nghĩa tiếng Anh: chọn xem nghĩa tiếng Việt luôn, hoặc xem nghĩa
      // tiếng Anh trước (rồi mới bấm tiếp để hiện tiếng Việt + ví dụ + chấm điểm).
      const viBtn = document.createElement('button');
      viBtn.className = 'reveal-btn';
      viBtn.textContent = 'Hiện nghĩa tiếng Việt';
      viBtn.onclick = ()=>{ vocabFlipped = true; render(); };
      if(timerLocked){ viBtn.disabled = true; viBtn.style.opacity = '0.55'; viBtn.dataset.timerBtn = 'Hiện nghĩa tiếng Việt'; viBtn.textContent = 'Hiện nghĩa tiếng Việt (' + timerLeft + 's)'; }
      if(vocabEnShownIdx !== vocabReviewIdx){
        viBtn.style.marginBottom = '10px';
        const enBtn = document.createElement('button');
        enBtn.className = 'reveal-btn';
        enBtn.textContent = 'Hiện nghĩa tiếng Anh';
        enBtn.style.background = 'var(--bg-elev)';
        enBtn.style.color = 'var(--ink)';
        enBtn.style.boxShadow = 'none';
        enBtn.style.border = '1px solid var(--line)';
        enBtn.onclick = ()=>{ vocabEnShownIdx = vocabReviewIdx; render(); };
        wrap.appendChild(viBtn);
        wrap.appendChild(enBtn);
      } else {
        wrap.appendChild(viBtn);
      }
    } else {
      const revealBtn = document.createElement('button');
      revealBtn.className = 'reveal-btn';
      revealBtn.textContent = 'Hiện nghĩa';
      revealBtn.onclick = ()=>{ vocabFlipped = true; render(); };
      if(timerLocked){ revealBtn.disabled = true; revealBtn.style.opacity = '0.55'; revealBtn.dataset.timerBtn = 'Hiện nghĩa'; revealBtn.textContent = 'Hiện nghĩa (' + timerLeft + 's)'; }
      wrap.appendChild(revealBtn);
    }
  } else {
    if(revCard && getRevState().result){
      const rs = getRevState();
      const feedback = document.createElement('div');
      feedback.className = 'type-feedback ' + ((rs.result==='ok' || rs.result==='ok-hint') ? 'correct' : 'wrong');
      feedback.textContent = rs.result==='ok' ? '✓ Chính xác!'
        : rs.result==='ok-hint' ? '✓ Đúng (có dùng gợi ý)'
        : rs.result==='close' ? '≈ Gần đúng — đúng là "' + w.word + '" (bạn gõ "' + rs.typed.trim() + '")'
        : rs.result==='gaveup' ? 'Đáp án: "' + w.word + '"'
        : (rs.typed.trim() ? '✗ Chưa đúng — bạn đã gõ: "' + rs.typed.trim() + '" (đúng: "' + w.word + '")' : '✗ Chưa đúng (đúng: "' + w.word + '")');
      wrap.insertBefore(feedback, wrap.querySelector('.card-stage').nextSibling);
    } else if(vocabReviewInputMode==='speak' && getSpeakState().result){
      const feedback = document.createElement('div');
      feedback.className = 'type-feedback correct';
      feedback.textContent = getSpeakState().result === 'ok' ? '✓ Phát âm chuẩn! Mình nghe được: "' + getSpeakState().heard + '"' : '✓ Gần đúng — mình nghe được: "' + getSpeakState().heard + '"';
      wrap.insertBefore(feedback, wrap.querySelector('.card-stage').nextSibling);
    } else if(vocabReviewInputMode==='dictation' && dictationVocabChecked){
      const feedback = document.createElement('div');
      feedback.className = 'type-feedback ' + (dictationVocabCorrect ? 'correct' : 'wrong');
      feedback.textContent = dictationVocabCorrect
        ? '✓ Chính xác!'
        : (dictationVocabValue.trim() ? `✗ Chưa đúng — bạn đã gõ: "${dictationVocabValue.trim()}" (đúng: "${w.word}")` : `✗ Bạn chưa gõ gì cả (đúng: "${w.word}")`);
      wrap.insertBefore(feedback, wrap.querySelector('.card-stage').nextSibling);
    } else if(vocabReviewInputMode==='quiz' && quizVocabCurrentChoices.length>=2){
      const choicesEl = document.createElement('div');
      choicesEl.className = 'quiz-choices answered';
      quizVocabCurrentChoices.forEach(choice=>{
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.disabled = true;
        const isCorrectChoice = normalizeForCompare(choice)===normalizeForCompare(w.meaning);
        const isChosen = choice === quizVocabSelectedChoice;
        btn.className = 'quiz-choice' + (isCorrectChoice ? ' correct' : '') + (isChosen && !isCorrectChoice ? ' wrong' : '');
        btn.innerHTML = escapeHtml(choice) + (isCorrectChoice ? ' ✓' : (isChosen ? ' ✗' : ''));
        choicesEl.appendChild(btn);
      });
      wrap.insertBefore(choicesEl, wrap.querySelector('.card-stage').nextSibling);
      if(quizVocabSelectedChoice === null){
        const timeout = document.createElement('div');
        timeout.className = 'type-feedback wrong';
        timeout.textContent = '✗ Bạn chưa chọn đáp án nào';
        wrap.insertBefore(timeout, choicesEl);
      }
    }

    const preview = {
      again: (()=>{ const c={...w}; gradeVocab(c,0); return c.interval; })(),
      hard: (()=>{ const c={...w}; gradeVocab(c,1); return c.interval; })(),
      good: (()=>{ const c={...w}; gradeVocab(c,2); return c.interval; })(),
      easy: (()=>{ const c={...w}; gradeVocab(c,3); return c.interval; })(),
    };
    const row = document.createElement('div');
    row.className = 'grade-row';
    row.innerHTML = `
      <button class="grade-btn grade-again"><span class="label">Quên</span><span class="interval">&lt;10p</span></button>
      <button class="grade-btn grade-hard"><span class="label">Khó</span><span class="interval">${fmtInterval(preview.hard)}</span></button>
      <button class="grade-btn grade-good"><span class="label">Nhớ</span><span class="interval">${fmtInterval(preview.good)}</span></button>
      <button class="grade-btn grade-easy"><span class="label">Dễ</span><span class="interval">${fmtInterval(preview.easy)}</span></button>
    `;
    const qualities = [0,1,2,3];
    row.querySelectorAll('.grade-btn').forEach((btn,i)=>{
      btn.onclick = ()=> applyVocabGrade(w, qualities[i]);
    });
    if(w.leech || w.mnemonic){
      const box = document.createElement('div');
      box.style.cssText = 'margin:0 16px 14px; padding:12px 14px; background:var(--bg-elev); border:1px solid var(--line); border-radius:12px; font-size:13.5px;';
      const lab = document.createElement('div');
      lab.style.cssText = 'font-weight:600; margin-bottom:6px;';
      lab.textContent = w.leech ? '🩹 Từ cứng đầu — ghi mẹo nhớ của riêng bạn' : '💡 Mẹo nhớ';
      box.appendChild(lab);
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.value = w.mnemonic || '';
      inp.placeholder = 'Hình ảnh, từ gần âm tiếng Việt, câu chuyện riêng…';
      inp.style.cssText = 'width:100%; box-sizing:border-box; padding:10px; border:1px solid var(--line); border-radius:8px; background:var(--bg); color:var(--ink); font:inherit;';
      inp.onchange = ()=>{ w.mnemonic = inp.value.trim(); saveDataSoon(); toast('Đã lưu mẹo nhớ'); };
      box.appendChild(inp);
      if(w.leech){
        const done = document.createElement('button');
        done.type = 'button';
        done.textContent = '✔ Đã thuộc rồi — bỏ khỏi bộ Từ cứng đầu';
        done.style.cssText = 'margin-top:8px; background:none; border:none; color:var(--teal); font:inherit; font-size:12.5px; cursor:pointer; padding:4px 0;';
        done.onclick = ()=>{ w.leech = false; w.lapses = 0; w.okStreak = 0; saveDataSoon(); toast('Đã bỏ khỏi bộ Từ cứng đầu'); render(); };
        box.appendChild(done);
      }
      wrap.appendChild(box);
    }
    if(vocabReviewInputMode === 'strict' && revCard && getRevState().result){
      const rs = getRevState();
      if(rs.result === 'wrong' || rs.result === 'gaveup') wrap.appendChild(renderStrictPenalty(w));
      else {
        const nb = document.createElement('button');
        nb.className = 'reveal-btn'; nb.textContent = 'Tiếp tục';
        nb.onclick = advanceVocabCard;
        wrap.appendChild(nb);
      }
    } else {
      wrap.appendChild(row);
    }
  }

  return wrap;
}
