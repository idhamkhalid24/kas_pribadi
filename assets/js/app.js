const SUPABASE_URL='https://myxrvipyodadnldtomzs.supabase.co';
const SUPABASE_ANON_KEY='sb_publishable_aG-kyasJNCEk2U9fN5T4qg_GfY0FpPH';
const OWNER_ID='rocky-hijab';
const KAS_SESSION_STORAGE_KEY='rocky_kas_session_token_v1';
let kasSessionToken='';
function readSavedKasSessionToken(){
  try{
    const saved=localStorage.getItem(KAS_SESSION_STORAGE_KEY)||'';
    if(saved)return saved;
  }catch(e){}
  try{
    const legacy=sessionStorage.getItem(KAS_SESSION_STORAGE_KEY)||'';
    if(legacy){
      localStorage.setItem(KAS_SESSION_STORAGE_KEY,legacy);
      sessionStorage.removeItem(KAS_SESSION_STORAGE_KEY);
      return legacy;
    }
  }catch(e){}
  return '';
}
function persistKasSessionToken(token){
  kasSessionToken=String(token||'').trim();
  try{
    if(kasSessionToken)localStorage.setItem(KAS_SESSION_STORAGE_KEY,kasSessionToken);
    else localStorage.removeItem(KAS_SESSION_STORAGE_KEY);
  }catch(e){}
  try{sessionStorage.removeItem(KAS_SESSION_STORAGE_KEY);}catch(e){}
}
kasSessionToken=readSavedKasSessionToken();

// === SERVER PUSAT SUPABASE SOURCE ===
// Kas Pribadi tetap menyimpan data finance di Supabase pribadi di atas,
// sedangkan omset kasir dibaca dari Server Pusat Supabase yang sama dengan aplikasi utama.
const SERVER_PUSAT_URL='https://ismjupxoiywttkrekmfg.supabase.co';
const SERVER_PUSAT_ANON_KEY='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlzbWp1cHhvaXl3dHRrcmVrbWZnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzkyNzc4MDEsImV4cCI6MjA5NDg1MzgwMX0.WVwqEdkPQ_x9NWR8QXTm85mIAvN8d9V2FaMJ2NiAMC0';
let serverPusatClient=null;
const kasArchiveClient=(typeof window!=='undefined'&&window.SamsungArchive)
  ? window.SamsungArchive.createClient({namespace:'kas_pribadi',supabaseUrl:SUPABASE_URL,supabaseAnonKey:SUPABASE_ANON_KEY})
  : null;
const pusatArchiveClientForKas=(typeof window!=='undefined'&&window.SamsungArchive)
  ? window.SamsungArchive.createClient({namespace:'rocky_pusat',supabaseUrl:SERVER_PUSAT_URL,supabaseAnonKey:SERVER_PUSAT_ANON_KEY})
  : null;
let kasArchiveBundleCache={ok:false,locked_months:[],tables:{},counts:{},fromOfflineCache:false,online:false};
let kasArchivedTxMonthsSet=new Set();
let kasArchiveLoadPromise=null;

async function ensureKasArchiveLoaded(force=false){
  if(!kasArchiveClient)return kasArchiveBundleCache;
  if(!force&&kasArchiveBundleCache&&kasArchiveBundleCache.cached_at&&(Date.now()-kasArchiveBundleCache.cached_at<20000)){
    return kasArchiveBundleCache;
  }
  if(kasArchiveLoadPromise&&!force)return kasArchiveLoadPromise;
  kasArchiveLoadPromise=(async()=>{
    try{
      const bundle=await kasArchiveClient.fetchArchiveBundle({lockedOnly:true});
      kasArchiveBundleCache=bundle||kasArchiveBundleCache;
      const archivedTxAll=[
        ...(kasArchiveBundleCache?.tables?.transactions||[]),
        ...(kasArchiveBundleCache?.tables?.manual_incomes||[])
      ];
      kasArchivedTxMonthsSet=window.SamsungArchive
        ? window.SamsungArchive.extractArchivedMonthsFromRows(archivedTxAll,'date')
        : new Set();
    }catch(e){
      console.warn('Gagal muat arsip Samsung kas_pribadi:',e?.message||e);
    }finally{
      kasArchiveLoadPromise=null;
      try{updateSamsungKasArchiveCard();}catch(_){}
    }
    return kasArchiveBundleCache;
  })();
  return kasArchiveLoadPromise;
}

function updateSamsungKasArchiveCard(){
  const pill=$('samsungKasStatusPill'),desc=$('samsungKasStatusDesc'),inp=$('samsungKasCloseMonth');
  if(inp&&!inp.value){
    const curMk=getLocalDateString().slice(0,7);
    inp.value=window.SamsungArchive?window.SamsungArchive.previousMonthKey(curMk):curMk;
  }
  if(!pill||!desc)return;
  const locked=Array.isArray(kasArchiveBundleCache?.locked_months)?kasArchiveBundleCache.locked_months:[];
  const txCount=(kasArchiveBundleCache?.tables?.transactions?.length||0)+(kasArchiveBundleCache?.tables?.manual_incomes?.length||0);
  if(kasArchiveBundleCache?.online){
    pill.innerText='Online Samsung';
    pill.style.background='#dcfce7';
    pill.style.color='#15803d';
    desc.innerText=`Terhubung ke Samsung Note 20 · ${locked.length} bulan terkunci (${locked.join(', ')||'belum ada'}) · ${txCount} transaksi arsip tersambung.`;
  }else if(txCount>0||locked.length>0){
    pill.innerText='Cache Offline';
    pill.style.background='#fef3c7';
    pill.style.color='#b45309';
    desc.innerText=`Samsung offline — memakai cache lokal aman (${locked.length} bulan terkunci · ${txCount} transaksi arsip).`;
  }else{
    pill.innerText='Menunggu';
    pill.style.background='#e0f2fe';
    pill.style.color='#0369a1';
    desc.innerText='Belum ada bulan terkunci di Samsung Note 20 atau sedang menghubungkan...';
  }
}

async function openSamsungDashboardFromKas(){
  if(!kasArchiveClient)return showToast('Modul arsip Samsung belum siap');
  try{
    showToast('Mencari URL HTTPS Samsung terbaru...',2000);
    const url=await kasArchiveClient.discoverUrl(true);
    if(!url)return showToast('URL Samsung belum terdaftar di Supabase',4000);
    window.open(url,'_blank','noopener');
  }catch(e){
    showToast('Gagal buka Dashboard Samsung: '+(e?.message||e),4000);
  }
}

async function refreshSamsungKasArchiveNow(){
  showToast('Menyinkronkan arsip Samsung...');
  await ensureKasArchiveLoaded(true);
  await Promise.all([loadTransactions(),loadZakatHistory(),loadCashDrawerAudits(),loadSalaryTargets()]);
  renderAllKasViews({forceReport:currentPage==='laporan'});
  showToast(kasArchiveBundleCache?.online?'Arsip Samsung tersinkron':'Samsung offline, memakai cache lokal');
}

async function lockKasMonthToSamsung(){
  if(!kasArchiveClient)return showToast('Modul arsip Samsung belum siap');
  const curMk=getLocalDateString().slice(0,7);
  const mk=String($('samsungKasCloseMonth')?.value||(window.SamsungArchive?window.SamsungArchive.previousMonthKey(curMk):curMk)).trim();
  if(!/^\d{4}-\d{2}$/.test(mk))return showToast('Pilih bulan (YYYY-MM) yang valid');
  if(!confirm(`Tutup Buku & Kunci Permanen bulan ${mk} ke Samsung Note 20?\n\nServer Samsung akan menarik data terbaru dari Supabase lalu mengunci arsip bulan ${mk} secara permanen.`))return;
  try{
    showToast(`Menyinkronkan & mengunci bulan ${mk}...`,4000);
    const res=await kasArchiveClient.lockMonth(mk,{lockedBy:'kas_pribadi_app'});
    await ensureKasArchiveLoaded(true);
    await Promise.all([loadTransactions(),loadZakatHistory(),loadCashDrawerAudits(),loadSalaryTargets()]);
    renderAllKasViews({forceReport:currentPage==='laporan'});
    showToast(`Bulan ${mk} LOCKED & VERIFIED (${res?.total_records||0} record aman di Samsung)!`,5000);
  }catch(e){
    showToast('Gagal kunci bulan ke Samsung: '+(e?.message||e),6000);
  }
}

function unlockKasMonthInSamsung(){
  if(!kasArchiveClient)return showToast('Modul arsip Samsung belum siap');
  const curMk=getLocalDateString().slice(0,7);
  const mk=String($('samsungKasCloseMonth')?.value||(window.SamsungArchive?window.SamsungArchive.previousMonthKey(curMk):curMk)).trim();
  if(!/^\d{4}-\d{2}$/.test(mk))return showToast('Pilih bulan (YYYY-MM) yang valid');
  openPasswordModal(async()=>{
    const pin=String($('confirmPasswordInput')?.value||'').trim();
    const typedPin=pin||prompt(`Konfirmasi PIN Kas Pribadi untuk Unlock Darurat bulan ${mk}:`);
    if(!typedPin)return;
    try{
      await kasArchiveClient.unlockMonth(mk,{pin:typedPin,reason:'Unlock darurat via app kas_pribadi'});
      await ensureKasArchiveLoaded(true);
      await loadTransactions();
      renderAllKasViews({forceReport:currentPage==='laporan'});
      showToast(`Kunci bulan ${mk} dibuka sementara.`);
    }catch(e){
      showToast('Gagal unlock darurat: '+(e?.message||e),5500);
    }
  });
}
const CASH_DRAWER_TABLE='cash_drawer_audits';
const EMERGENCY_FUND_TABLE='emergency_fund_entries';
const GOLD_PURCHASES_TABLE='gold_purchases';
const OPENING_BALANCE_TABLE='opening_balances';
const OPENING_BALANCE_LOCAL_BACKUP_KEY='kas_opening_balances_v1';
const ROCKY_STAFF_NOTIFY_WORKER_BASE_URL='https://ulxirpihvpgcgmkontnp.supabase.co/functions/v1/rocky-notif';
const ROCKY_STAFF_NOTIFY_CASH_DRAWER_URL=ROCKY_STAFF_NOTIFY_WORKER_BASE_URL+'/notify-cash-drawer-status';
const KAS_PIN_FUNCTION_BASE_URL='https://myxrvipyodadnldtomzs.supabase.co/functions/v1/clever-responder';
const ROCKY_KAS_VERIFY_PIN_URL=KAS_PIN_FUNCTION_BASE_URL+'/auth-kas-verify';
const ROCKY_KAS_CHECK_SESSION_URL=KAS_PIN_FUNCTION_BASE_URL+'/auth-kas-check';

let supabaseClient=null,transactions=[],zakatHistory=[],emergencyFundHistory=[],goldPurchases=[],openingBalances=[],expenseCategories=[],cashDrawerAudits=[],receivables=[],currentFilter='today',currentFinanceReportFilter='month',pendingAction=null,currentPage='home';
let autoDebitSettings={enabled:false,amount:0,last_run_date:null};
let firebaseDb=null,firebaseUnsub=null,todayFirebaseUnsub=null,firebaseUploadDate='',firebaseIncomeRows=[],firebaseIncomeTotal=0,todayFirebaseIncomeRows=[],todayFirebaseIncomeTotal=0,pendingFirebaseUploads=[],monthValidityBusy=false,emergencyFundTableReady=false,goldTableReady=false,cashDrawerTableReady=false,openingBalanceTableReady=false;
const HISTORY_PAGE_SIZE=15;
let historyVisibleCount=HISTORY_PAGE_SIZE,currentGoldHomeTab='buy',currentCashDrawerFilter='today',cashDrawerEditingId=null;
function $(id){return document.getElementById(id)}
function resetHistoryPaging(){historyVisibleCount=HISTORY_PAGE_SIZE}
function loadMoreTransactions(){historyVisibleCount+=HISTORY_PAGE_SIZE;render()}
function toggleHomeSection(id){
  const el=$(id);if(!el)return;
  el.classList.toggle('is-collapsed');
}
function setGoldHomeTab(tab='buy'){
  currentGoldHomeTab=['buy','history','calc'].includes(tab)?tab:'buy';
  ['buy','history','calc'].forEach(name=>{
    const btn=$('goldHomeTab-'+name),panel=$('goldPanel-'+name);
    if(btn)btn.classList.toggle('active',name===currentGoldHomeTab);
    if(panel)panel.classList.toggle('active',name===currentGoldHomeTab);
  });
}
function renderActiveFilterChip(){
  const box=$('activeFilterChips');if(!box)return;
  const label=typeof getPeriodLabel==='function'?getPeriodLabel():'Riwayat';
  const clear=currentFilter==='all'?'':`<button type="button" onclick="changeFilter('all')" aria-label="Hapus filter aktif">x</button>`;
  box.innerHTML=`<span class="active-filter-chip">${escapeHtml(label)}${clear}</span>`;
}
function isSupabaseConfigured(){return SUPABASE_URL&&SUPABASE_ANON_KEY&&!SUPABASE_URL.includes('ISI_')&&!SUPABASE_ANON_KEY.includes('ISI_')}
function initSupabase(){if(!isSupabaseConfigured()){showToast('Supabase belum disetting');return false}supabaseClient=window.supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY);return true}
function goPage(p){currentPage=p;['home','history','laci','laporan','firebase'].forEach(x=>{ const page=$('page'+x[0].toUpperCase()+x.slice(1)); if(page)page.classList.toggle('active',x===p); const nav=$('nav-'+x); if(nav)nav.classList.toggle('active',x===p)}); render(); if(p==='firebase')startFirebaseWatch(firebaseUploadDate||getLocalDateString()); if(p==='laporan')renderFinanceReport(); if(p==='laci')renderCashDrawerPage(); }
let kasRefreshBusy=false;
async function loadReceivables() {
  if (!supabaseClient) return;
  try {
    const {data, error} = await supabaseClient.from('receivables').select('*').eq('owner_id', OWNER_ID).order('status', {ascending: false}).order('id', {ascending: false});
    if (!error) receivables = data || [];
  } catch (e) {
    console.warn('loadReceivables err:', e);
  }
}
async function refreshApp(){if(kasRefreshBusy)return;kasRefreshBusy=true;showToast('Menyinkronkan data...',2000);await Promise.all([loadTransactions(),loadZakatHistory(),loadEmergencyFundHistory(),loadGoldPurchases(),loadExpenseCategories(),loadCashDrawerAudits(),loadSalaryTargets(),loadReceivables()]);await migrateLegacyEmergencyAndGoldFromTransactions();await checkAndCreateMissingFirebaseUsers();checkEmergencyFundAlerts();checkZakatAlerts();checkCashDrawerMinusAlert();await Promise.all([refreshFirebaseIncome(),refreshTodayFirebaseIncome()]);render();kasRefreshBusy=false;showToast('Data diperbarui')}

async function refreshKasApp(){
  if(kasRefreshBusy)return;
  if(!kasInitCompleted){
    if(!kasInitInFlight&&isKasAppUnlocked())await initApp();
    return;
  }
  if(!supabaseClient)return;
  kasRefreshBusy=true;
  const btn=$('kasRefreshBtn'),st=$('statusText'),sb=$('statusBadge');
  const oldBtnText=btn?btn.textContent:'Refresh';
  if(btn){btn.disabled=true;btn.classList.add('is-loading');btn.textContent='Refresh...';}
  if(st)st.innerText='Refresh...';
  if(sb){sb.style.background='#e0f2fe';sb.style.color='#0369a1';}
  try{
    await runKasSync({
      personal:true,
      serverPusat:true,
      digital:true,
      selectedServerDate:currentPage==='firebase',
      forceRender:true,
      throwOnError:true
    });
    ensureKasRealtimeChannels(false);
    try{await refreshGoldPrice(false);}catch(e){console.warn('Refresh harga emas gagal:',e)}
    try{await refreshStockWatchlist(false);}catch(e){console.warn('Refresh saham IDX gagal:',e)}
    lastMarketSyncAt=Date.now();
    showToast('Data kas direfresh');
  }catch(e){
    console.error(e);
    if(st)st.innerText='Error';
    if(sb){sb.style.background='var(--red-light)';sb.style.color='var(--red)';}
    showToast('Gagal refresh: '+(e.message||e),5000);
  }finally{
    if(btn){btn.disabled=false;btn.classList.remove('is-loading');btn.textContent=oldBtnText||'Refresh';}
    kasRefreshBusy=false;
    updateKasRealtimeBadge();
  }
}

let transactionKeyboardFixReady=false,transactionKeyboardTimer=null;
function bindTransactionKeyboardFix(){
  if(transactionKeyboardFixReady)return;
  transactionKeyboardFixReady=true;
  const schedule=()=>{
    if(transactionKeyboardTimer)clearTimeout(transactionKeyboardTimer);
    if(window.requestAnimationFrame)requestAnimationFrame(adjustTransactionModalForKeyboard);
    transactionKeyboardTimer=setTimeout(adjustTransactionModalForKeyboard,60);
  };
  try{window.addEventListener('resize',schedule,{passive:true});}catch(e){window.addEventListener('resize',schedule);}
  try{window.addEventListener('orientationchange',schedule,{passive:true});}catch(e){window.addEventListener('orientationchange',schedule);}
  if(window.visualViewport){
    try{window.visualViewport.addEventListener('resize',schedule,{passive:true});}catch(e){window.visualViewport.addEventListener('resize',schedule);}
    try{window.visualViewport.addEventListener('scroll',schedule,{passive:true});}catch(e){window.visualViewport.addEventListener('scroll',schedule);}
  }
  document.addEventListener('focusin',e=>{const m=$('transactionModal');if(m&&m.contains(e.target))schedule();},true);
  document.addEventListener('focusout',e=>{const m=$('transactionModal');if(m&&m.contains(e.target))setTimeout(adjustTransactionModalForKeyboard,180);},true);
}
function resetTransactionModalKeyboardPosition(){
  const modal=$('transactionModal');if(!modal)return;
  modal.classList.remove('keyboard-open');
  modal.style.removeProperty('--modal-vvh');
  modal.style.removeProperty('--modal-vvo');
  modal.style.removeProperty('--modal-keyboard');
  modal.style.removeProperty('height');
  modal.style.removeProperty('top');
  modal.style.removeProperty('bottom');
}
function adjustTransactionModalForKeyboard(){
  const modal=$('transactionModal');
  if(!modal||modal.classList.contains('hidden'))return;
  const vv=window.visualViewport;
  const layoutH=window.innerHeight||document.documentElement.clientHeight||screen.height||0;
  const visibleH=Math.max(280,Math.floor(vv&&vv.height?vv.height:layoutH));
  const offsetTop=Math.max(0,Math.floor(vv&&typeof vv.offsetTop==='number'?vv.offsetTop:0));
  const hiddenByKeyboard=Math.max(0,Math.floor(layoutH-visibleH-offsetTop));
  const activeInModal=modal.contains(document.activeElement);
  const mustLift=modal.classList.contains('fab-full-mode')||activeInModal||hiddenByKeyboard>70;
  modal.style.setProperty('--modal-vvh',visibleH+'px');
  modal.style.setProperty('--modal-vvo',offsetTop+'px');
  modal.style.setProperty('--modal-keyboard',hiddenByKeyboard+'px');
  if(mustLift){
    modal.classList.add('keyboard-open');
    // Android WebView kadang tidak mengecilkan fixed element saat keyboard tampil.
    // Tinggi dan top dipaksa mengikuti visualViewport agar modal tidak ketutup keyboard.
    modal.style.height=visibleH+'px';
    modal.style.top=offsetTop+'px';
    modal.style.bottom='auto';
  }else{
    modal.classList.remove('keyboard-open');
    modal.style.removeProperty('height');
    modal.style.removeProperty('top');
    modal.style.removeProperty('bottom');
  }
}
function prepareTransactionModalForKeyboard(){
  bindTransactionKeyboardFix();
  adjustTransactionModalForKeyboard();
  setTimeout(adjustTransactionModalForKeyboard,80);
  setTimeout(adjustTransactionModalForKeyboard,260);
  setTimeout(adjustTransactionModalForKeyboard,520);
}

function focusTransactionAmountInput(opts={}){
  const amount=$('amount');
  if(!amount)return;
  const keepAdvancedOpen=!!(opts&&opts.keepAdvancedOpen);
  try{amount.blur();}catch(e){}
  const doFocus=()=>{
    const adv=$('transactionAdvanced');
    if(adv&&!keepAdvancedOpen)adv.open=false;
    try{adjustTransactionModalForKeyboard();}catch(e){}
    try{amount.focus({preventScroll:true});}catch(e){try{amount.focus();}catch(_){}}
    try{adjustTransactionModalForKeyboard();}catch(e){}
    try{amount.scrollIntoView({block:'center',inline:'nearest'});}catch(e){}
    try{
      const len=String(amount.value||'').length;
      amount.setSelectionRange(len,len);
    }catch(e){}
  };
  if(window.requestAnimationFrame)requestAnimationFrame(doFocus);
  setTimeout(doFocus,80);
}
function openTransactionModal(opts={}){
  const isFab=!!(opts&&opts.fromFab);
  const inputDate=$('inputDate'),type=$('type'),adv=$('transactionAdvanced'),modal=$('transactionModal'),desc=$('description'),fsEl=$('expenseFundingSource');
  if(inputDate)inputDate.value=getLocalDateString();
  // Khusus tombol FAB + Transaksi: langsung terbuka penuh seperti gambar pertama.
  // Detail lanjutan otomatis tampil, tipe otomatis Pengeluaran, kategori langsung muncul,
  // jadi tidak perlu klik Detail lanjutan dulu.
  if(type){
    if(opts.type==='stock_purchase'||opts.type==='saldo_awal'||opts.type==='income'||opts.type==='expense')type.value=opts.type;
    else if(isFab||opts.fundingSource==='emergency_fund'||opts.fundingSource==='laci')type.value='expense';
  }
  if(fsEl)fsEl.value=(opts.fundingSource==='emergency_fund'||opts.fundingSource==='laci')?opts.fundingSource:'main';
  if(adv)adv.open=!!isFab;
  if(desc)try{desc.blur();}catch(e){}
  renderCategorySelects();
  updatePlaceholder();
  if(adv)adv.open=!!isFab;
  if(modal){
    modal.classList.remove('hidden');
    modal.classList.toggle('fab-full-mode',isFab);
    try{const box=modal.querySelector('.box');if(isFab&&box)box.scrollTop=0;}catch(e){}
  }
  prepareTransactionModalForKeyboard();
  focusTransactionAmountInput({keepAdvancedOpen:isFab});
}
function openFabTransactionModal(){openTransactionModal({fromFab:true})}
function closeTransactionModal(){const modal=$('transactionModal');if(modal){modal.classList.add('hidden');modal.classList.remove('fab-full-mode');resetTransactionModalKeyboardPosition()}}

const DEFAULT_CATEGORY_NAME='Lainnya';
const OPS_CATEGORY_NAME='Operasional Toko';
const ZAKAT_CATEGORY_NAME='Zakat';
const ZAKAT_PREFIX='[ZAKAT:';
const EMERGENCY_CATEGORY_NAME='Dana Darurat';
const EMERGENCY_RATE=0.05;
const EMERGENCY_PREFIX='[DANA_DARURAT:';
const EMERGENCY_FUNDED_PREFIX='[SUMBER:DANA_DARURAT] ';
const LACI_FUNDED_PREFIX='[SUMBER:LACI] ';
const STOCK_PURCHASE_CATEGORY_NAME='Belanja Barang Toko';
const STOCK_PURCHASE_PREFIX='[BELANJA_TOKO] ';
const SALDO_AWAL_CATEGORY_NAME='Saldo Awal Bulan Lalu';
const SALDO_AWAL_PREFIX='[SALDO_AWAL] ';
const GOLD_CATEGORY_NAME='Tabungan Emas';
const GOLD_PREFIX='[EMAS:BELI:';
const GOLD_SELL_PREFIX='[EMAS:JUAL:';
const CASH_DRAWER_ADJ_PREFIX='[SELISIH_LACI:';
const CASH_DRAWER_MINUS_CATEGORY_NAME='Selisih Kas Minus';
const CASH_DRAWER_PLUS_CATEGORY_NAME='Selisih Kas Lebih';
// === DANA GAJI ===
const SALARY_FUND_PREFIX='[DANA_GAJI:';
const SALARY_CATEGORY_NAME='Gaji & Bonus';
const SALARY_FUND_TARGET_KEY='kas_dana_gaji_target_v1';
// === AUTO DEBET HARIAN (meniru auto debet ATM) ===
const AUTO_DEBIT_PREFIX='[AUTODEBET:';
const AUTO_DEBIT_CATEGORY_NAME='Auto Debet Harian';
const GOLD_ADMIN_FEE=2500;
const GOLD_TROY_OUNCE_GRAM=31.1034768;
const GOLD_PRICE_CACHE_KEY='kas_gold_price_cache_v2';
const GOLD_MANUAL_PRICE_KEY='kas_gold_manual_price_v1';
// Sumber harga dibuat 1 sumber saja: Pegadaian Tring.
// Catatan: halaman resmi Pegadaian sering tidak melepas angka harga ke HTML statis/CORS,
// jadi app mengambilnya lewat 1 proxy milik kamu. Proxy hanya boleh mengembalikan data Pegadaian.
const PEGADAIAN_GOLD_PAGE='https://pegadaian.co.id/harga-emas';
const PEGADAIAN_GOLD_API='https://pegadaian-proxy.vercel.app/api/harga-emas';
const GOLD_SPOT_BACKUP_API=ROCKY_STAFF_NOTIFY_WORKER_BASE_URL+'/gold-spot';
const PEGADAIAN_GOLD_FETCH_ROUTES=[
  {kind:'pegadaian_proxy',url:PEGADAIAN_GOLD_API,label:'Pegadaian Tring'},
  {kind:'gold_spot_backup',url:GOLD_SPOT_BACKUP_API,label:'Spot Dunia 24K (Cadangan - goldprice.dev)'}
];
let goldPriceState={price:0,buyback:0,source:'',recordedDate:'',updatedAt:'',cached:false,manual:false,isFallback:false,url:''};

const STOCK_WATCHLIST_KEY='kas_stock_watchlist_v1';
const STOCK_QUOTES_CACHE_KEY='kas_stock_quotes_cache_v1';
const IDX_STOCK_API=ROCKY_STAFF_NOTIFY_WORKER_BASE_URL+'/idx-stock';
let stockWatchlistState={tickers:['BRIS.JK','BBRI.JK'],items:{},updatedAtMs:0,cached:false,busy:false};
let goldPriceBusy=false;
let goldBuySyncing=false;
let goldBuyMode='gram';
let goldSellSyncing=false;
let goldSellMode='gram';
const GOLD_LOCAL_BACKUP_KEY='kas_tabungan_emas_v1';
const EMERGENCY_HISTORY_ID_OFFSET=7000000000000;
function isMissingTableError(err){
  if(!err)return false;
  const code=String(err.code||'');
  const msg=String(err.message||err.details||'');
  return code==='42P01'||code==='PGRST205'||/could not find the table|relation .* does not exist/i.test(msg);
}
function extractMetaTagId(desc,tag){
  const re=new RegExp(`(?:\\[${tag}:|\\|${tag}:)(\\d+)`,'i');
  const m=String(desc||'').match(re);
  return m?(Number(m[1])||null):null;
}
function isEmergencyFundedTx(t={}){
  return !!(t&&t.type==='expense'&&String(t.description||'').includes(EMERGENCY_FUNDED_PREFIX));
}
function cleanEmergencyFundedDesc(desc){
  return String(desc||'')
    .replace(/\[SUMBER:DANA_DARURAT\]\s*/gi,'')
    .replace(/\[(?:EF|GP):[^\]]+\]\s*/gi,'')
    .trim();
}
function isStockPurchaseTx(t={}){
  if(!t||t.type!=='expense')return false;
  if(isCashOut(t)||isEmergencyFundedTx(t))return false;
  const desc=String(t.description||'');
  const cat=String(t.category_name||'').trim().toLowerCase();
  return /\[BELANJA_TOKO\]/i.test(desc)||cat===STOCK_PURCHASE_CATEGORY_NAME.toLowerCase();
}
function isStockPurchaseLaciTx(t={}){
  return isStockPurchaseTx(t)&&(/\[SUMBER:LACI\]/i.test(String(t.description||''))||String(t.description||'').startsWith(OPS_PREFIX));
}
function cleanStockPurchaseDesc(desc){
  return String(desc||'')
    .replace(/^\[OPS\]\s*/i,'')
    .replace(/\[BELANJA_TOKO\]\s*/gi,'')
    .replace(/\[SUMBER:LACI\]\s*/gi,'')
    .trim()||STOCK_PURCHASE_CATEGORY_NAME;
}
function isSaldoAwalTx(t={}){
  if(!t||t.type!=='income')return false;
  const desc=String(t.description||'').trim();
  const cat=String(t.category_name||'').trim().toLowerCase();
  return /^\[SALDO_AWAL\]/i.test(desc)||cat===SALDO_AWAL_CATEGORY_NAME.toLowerCase();
}
function cleanSaldoAwalDesc(desc){
  return String(desc||'').replace(/^\[SALDO_AWAL\]\s*/i,'').trim()||SALDO_AWAL_CATEGORY_NAME;
}
function getResolvedMovedOpsCategoryName(t={}){
  const byId=(typeof getCategoryById==='function'&&t&&t.category_id)?getCategoryById(t.category_id):null;
  return String((byId&&byId.name)||(t&&t.category_name)||'').trim();
}
function isMovedOpsExpense(t={}){
  if(!t||t.type!=='expense'||isEmergencyFundedTx(t)||isStockPurchaseTx(t))return false;
  if(!String(t.description||'').startsWith(OPS_PREFIX))return false;
  const catName=getResolvedMovedOpsCategoryName(t).toLowerCase();
  return !!(catName&&catName!==OPS_CATEGORY_NAME.toLowerCase());
}
function isLaciFundedTx(t={}){
  if(!t||t.type!=='expense'||isEmergencyFundedTx(t)||isStockPurchaseTx(t))return false;
  return /\[SUMBER:LACI\]/i.test(String(t.description||''))||isMovedOpsExpense(t);
}
function cleanLaciFundedDesc(desc){
  return String(desc||'')
    .replace(/^\[OPS\]\s*/i,'')
    .replace(/\[SUMBER:LACI\]\s*/gi,'')
    .trim();
}
function stripExpenseSourcePrefixes(desc){
  return String(desc||'')
    .replace(/^\[OPS\]\s*/i,'')
    .replace(/\[BELANJA_TOKO\]\s*/gi,'')
    .replace(/\[SUMBER:LACI\]\s*/gi,'')
    .trim();
}
function isGoldSellTx(t={}){
  return !!(t&&t.type==='income'&&String(t.description||'').includes(GOLD_SELL_PREFIX));
}
function normalizeCategoryRecord(r={}){return {id:Number(r.id)||Date.now(),owner_id:r.owner_id||OWNER_ID,name:String(r.name||'').trim(),sort_order:Number(r.sort_order||0),created_at:r.created_at||''}}
function sortExpenseCategories(){expenseCategories=(expenseCategories||[]).filter(c=>c&&c.name).sort((a,b)=>Number(a.sort_order||0)-Number(b.sort_order||0)||String(a.name).localeCompare(String(b.name),'id'))}
function getCategoryById(id){return (expenseCategories||[]).find(c=>String(c.id)===String(id))||null}
function getCategoryByName(name){return (expenseCategories||[]).find(c=>String(c.name||'').toLowerCase()===String(name||'').toLowerCase())||null}
function isZakatExpenseTx(t={}){
  const desc=String(t&&t.description||'');
  const cat=String(t&&t.category_name||'');
  return !!(t&&t.type==='expense'&&(desc.includes(ZAKAT_PREFIX)||cat.toLowerCase()===ZAKAT_CATEGORY_NAME.toLowerCase()||/^Zakat\s+Mal/i.test(desc)));
}
function cleanZakatDesc(desc){return String(desc||'Zakat Mal').replace(/\s*\[ZAKAT:[^\]]+\]\s*/g,'').trim()||'Zakat Mal'}
function getDefaultExpenseCategory(){return getCategoryByName(DEFAULT_CATEGORY_NAME)||expenseCategories[0]||null}
async function loadExpenseCategories(){
  if(!supabaseClient)return [];
  const {data,error}=await supabaseClient.from('expense_categories').select('*').eq('owner_id',OWNER_ID).order('sort_order',{ascending:true}).order('name',{ascending:true});
  if(error){
    if(isMissingTableError(error)){
      expenseCategories=[];
      showToast('Tabel kategori belum ada. Jalankan SQL kategori dulu.');
    }else if(!(expenseCategories&&expenseCategories.length)){
      expenseCategories=[];
    }
    throw error;
  }
  expenseCategories=(data||[]).map(normalizeCategoryRecord);sortExpenseCategories();return expenseCategories;
}
async function insertExpenseCategory(name,sortOrder=0){
  name=String(name||'').trim();if(!name)throw new Error('Nama kategori kosong');
  const row={id:Date.now()+Math.floor(Math.random()*999),owner_id:OWNER_ID,name,sort_order:sortOrder};
  const {error}=await supabaseClient.from('expense_categories').insert(row);
  if(error)throw error;return row;
}
async function ensureDefaultExpenseCategories(){
  if(!supabaseClient)return;
  try{
    if(!getCategoryByName(DEFAULT_CATEGORY_NAME)){await insertExpenseCategory(DEFAULT_CATEGORY_NAME,1)}
    if(!getCategoryByName(OPS_CATEGORY_NAME)){await insertExpenseCategory(OPS_CATEGORY_NAME,2)}
    if(!getCategoryByName(ZAKAT_CATEGORY_NAME)){await insertExpenseCategory(ZAKAT_CATEGORY_NAME,3)}
    if(!getCategoryByName(EMERGENCY_CATEGORY_NAME)){await insertExpenseCategory(EMERGENCY_CATEGORY_NAME,4)}
    if(!getCategoryByName(GOLD_CATEGORY_NAME)){await insertExpenseCategory(GOLD_CATEGORY_NAME,5)}
    if(!getCategoryByName(CASH_DRAWER_MINUS_CATEGORY_NAME)){await insertExpenseCategory(CASH_DRAWER_MINUS_CATEGORY_NAME,6)}
    if(!getCategoryByName(AUTO_DEBIT_CATEGORY_NAME)){await insertExpenseCategory(AUTO_DEBIT_CATEGORY_NAME,7)}
    await loadExpenseCategories();
  }catch(e){console.warn('Default kategori gagal:',e);}
}
async function migrateLegacyExpenseCategories(){
  const def=getDefaultExpenseCategory();
  if(!supabaseClient||!def)return;
  const legacy=(transactions||[]).filter(t=>t.type==='expense'&&!isCashOut(t)&&!isStockPurchaseTx(t)&&!t.category_id&&!String(t.category_name||'').trim());
  if(!legacy.length)return;
  try{
    for(let i=0;i<legacy.length;i+=80){
      const ids=legacy.slice(i,i+80).map(t=>Number(t.id));
      const {error}=await supabaseClient.from('transactions').update({category_id:def.id,category_name:def.name}).eq('owner_id',OWNER_ID).in('id',ids);
      if(error)throw error;
    }
    transactions=(transactions||[]).map(t=>legacy.some(x=>Number(x.id)===Number(t.id))?{...t,category_id:def.id,category_name:def.name}:t);
    showToast(`${legacy.length} pengeluaran lama masuk kategori ${def.name}`);
  }catch(e){console.warn('Migrasi kategori lama gagal:',e);showToast('Migrasi kategori lama gagal: '+(e.message||e));}
}
function renderCategorySelects(selectedId){
  const sel=$('expenseCategorySelect');
  sortExpenseCategories();
  if(sel){
    if(!expenseCategories.length){sel.innerHTML='<option value="">Jalankan SQL kategori dulu</option>';}
    else{
      const def=getDefaultExpenseCategory();
      const value=selectedId||sel.value||(def?def.id:'');
      sel.innerHTML=expenseCategories.map(c=>`<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
      if(value)sel.value=String(value);
    }
  }
  if(typeof renderEditTxCategorySelect==='function')renderEditTxCategorySelect(selectedId);
  if(typeof updateExpenseFundingHint==='function')updateExpenseFundingHint();
}
function isProtectedMergeSourceCategory(name){
  const lower=String(name||'').trim().toLowerCase();
  return [
    DEFAULT_CATEGORY_NAME,
    OPS_CATEGORY_NAME,
    ZAKAT_CATEGORY_NAME,
    EMERGENCY_CATEGORY_NAME,
    GOLD_CATEGORY_NAME,
    CASH_DRAWER_MINUS_CATEGORY_NAME,
    CASH_DRAWER_PLUS_CATEGORY_NAME,
    AUTO_DEBIT_CATEGORY_NAME,
    SALARY_CATEGORY_NAME,
    STOCK_PURCHASE_CATEGORY_NAME
  ].some(x=>String(x||'').toLowerCase()===lower);
}
function getCategoryMergeTargets(excludeId){
  sortExpenseCategories();
  const blocked=new Set([
    ZAKAT_CATEGORY_NAME.toLowerCase(),
    EMERGENCY_CATEGORY_NAME.toLowerCase(),
    GOLD_CATEGORY_NAME.toLowerCase(),
    CASH_DRAWER_MINUS_CATEGORY_NAME.toLowerCase(),
    CASH_DRAWER_PLUS_CATEGORY_NAME.toLowerCase(),
    STOCK_PURCHASE_CATEGORY_NAME.toLowerCase()
  ]);
  return (expenseCategories||[]).filter(c=>String(c.id)!==String(excludeId)&&!blocked.has(String(c.name||'').trim().toLowerCase()));
}
function resetCategoryForm(){
  const id=$('categoryEditId'),inp=$('categoryNameInput'),btn=$('btnSaveCategory'),wrap=$('categoryMergeWrap'),sel=$('categoryMergeTarget');
  if(id)id.value='';
  if(inp){inp.value='';inp.focus()}
  if(btn)btn.innerText='Simpan Kategori';
  if(wrap)wrap.classList.add('hidden');
  if(sel)sel.innerHTML='';
}
function renderCategoryModal(){
  renderCategorySelects();
  const list=$('categoryList');if(!list)return;
  if(!expenseCategories.length){list.innerHTML='<div class="empty">Belum ada kategori. Jalankan SQL lalu tambah kategori.</div>';return;}
  const usage={};(transactions||[]).forEach(t=>{if(t.type==='expense'&&!isCashOut(t)&&!isStockPurchaseTx(t)){const nm=getExpenseCategoryName(t);usage[nm]=(usage[nm]||0)+1}});
  list.innerHTML=expenseCategories.map(c=>{
    const isDefault=String(c.name).toLowerCase()===DEFAULT_CATEGORY_NAME.toLowerCase();
    const used=usage[c.name]||0;
    return `<div class="category-manage-row"><div style="min-width:0"><b style="font-size:13px;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(c.name)}${isDefault?'<span class="lock-badge">WAJIB</span>':''}</b><small style="color:var(--muted);font-size:10px">${used} transaksi</small></div><div class="category-actions"><button class="mini-btn" type="button" onclick="editCategory(${c.id})">Edit</button><button class="mini-btn danger" type="button" ${isDefault?'disabled style="opacity:.45"':''} onclick="deleteCategory(${c.id})">Hapus</button></div></div>`;
  }).join('');
}
function openCategoryModal(){
  const modal=$('categoryModal');
  if(!modal){showToast('Modal kategori belum ditemukan');return;}
  document.body.classList.add('category-modal-open');
  modal.classList.remove('hidden');
  modal.style.zIndex='5000';
  modal.scrollTop=0;
  resetCategoryForm();
  renderCategoryModal();
  setTimeout(()=>{const inp=$('categoryNameInput');if(inp){inp.scrollIntoView({block:'center',behavior:'smooth'});inp.focus();}},120);
}
function closeCategoryModal(){$('categoryModal').classList.add('hidden');document.body.classList.remove('category-modal-open');resetCategoryForm();renderCategorySelects();}
function editCategory(id){
  const c=getCategoryById(id);if(!c)return;
  $('categoryEditId').value=c.id;
  $('categoryNameInput').value=c.name;
  $('btnSaveCategory').innerText='Simpan Edit';
  const wrap=$('categoryMergeWrap'),sel=$('categoryMergeTarget');
  if(wrap&&sel){
    const targets=getCategoryMergeTargets(c.id);
    if(!isProtectedMergeSourceCategory(c.name)&&targets.length){
      sel.innerHTML=targets.map(t=>`<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('');
      const looksOps=/oprasional|operasional/i.test(String(c.name||''));
      const opsTarget=looksOps?targets.find(t=>String(t.name||'').trim().toLowerCase()===OPS_CATEGORY_NAME.toLowerCase()):null;
      if(opsTarget)sel.value=String(opsTarget.id);
      wrap.classList.remove('hidden');
    }else{
      sel.innerHTML='';
      wrap.classList.add('hidden');
    }
  }
  $('categoryNameInput').focus();
}
async function mergeCategoryInto(sourceId,targetId){
  if(!supabaseClient){showToast('Supabase belum aktif');return false;}
  const source=getCategoryById(sourceId);
  const target=getCategoryById(targetId);
  if(!source||!target){showToast('Kategori asal/tujuan tidak ditemukan');return false;}
  if(String(source.id)===String(target.id)){showToast('Pilih kategori tujuan yang berbeda');return false;}
  if(isProtectedMergeSourceCategory(source.name)){
    showToast(`Kategori sistem "${source.name}" tidak bisa digabung/dihapus`);
    return false;
  }
  const srcId=Number(source.id),srcLower=String(source.name||'').trim().toLowerCase();
  const tgtId=Number(target.id),tgtName=target.name;
  const matchingRows=(transactions||[]).filter(t=>{
    if(!t||t.type!=='expense'||isCashOut(t)||isStockPurchaseTx(t))return false;
    if(Number(t.category_id)===srcId)return true;
    const rowCat=String(t.category_name||'').trim().toLowerCase();
    return (!t.category_id||!getCategoryById(t.category_id))&&rowCat&&rowCat===srcLower;
  });
  const extraIds=matchingRows.filter(t=>Number(t.category_id)!==srcId).map(t=>Number(t.id)).filter(Boolean);
  try{
    const {error:updErr}=await supabaseClient
      .from('transactions')
      .update({category_id:tgtId,category_name:tgtName})
      .eq('owner_id',OWNER_ID)
      .eq('category_id',srcId);
    if(updErr)throw updErr;
    for(let i=0;i<extraIds.length;i+=80){
      const chunk=extraIds.slice(i,i+80);
      const {error:extraErr}=await supabaseClient
        .from('transactions')
        .update({category_id:tgtId,category_name:tgtName})
        .eq('owner_id',OWNER_ID)
        .in('id',chunk);
      if(extraErr)throw extraErr;
    }
    const {error:delErr}=await supabaseClient
      .from('expense_categories')
      .delete()
      .eq('owner_id',OWNER_ID)
      .eq('id',srcId);
    if(delErr)throw delErr;
    await Promise.all([loadExpenseCategories(),loadTransactions()]);
    resetCategoryForm();
    renderCategoryModal();
    renderCategorySelects(tgtId);
    render();
    if(typeof renderCashFisik==='function')renderCashFisik();
    if(currentPage==='laporan')renderFinanceReport();
    showToast(`Kategori "${source.name}" digabung ke "${tgtName}" (${matchingRows.length} transaksi)`,5000);
    return true;
  }catch(e){
    showToast('Gagal gabung kategori: '+(e.message||e));
    return false;
  }
}
async function mergeCategoryFromModal(){
  const editId=$('categoryEditId')?$('categoryEditId').value:'';
  const targetId=$('categoryMergeTarget')?$('categoryMergeTarget').value:'';
  const source=getCategoryById(editId),target=getCategoryById(targetId);
  if(!source){showToast('Pilih Edit pada kategori yang ingin digabung dulu');return;}
  if(!target){showToast('Pilih kategori tujuan dulu');return;}
  if(!confirm(`Gabungkan semua transaksi dari "${source.name}" ke "${target.name}"?\nStatus potong laci / kas pribadi masing-masing transaksi tetap dipertahankan, lalu kategori "${source.name}" dihapus.`))return;
  await mergeCategoryInto(source.id,target.id);
}
async function saveCategoryFromModal(){
  const input=$('categoryNameInput');
  if(!input){showToast('Kolom nama kategori belum tampil, buka ulang modal kategori');return;}
  const name=String(input.value||'').trim();if(!name){showToast('Nama kategori wajib diisi');input.focus();return;}
  const editId=$('categoryEditId')?$('categoryEditId').value:'';
  const duplicate=(expenseCategories||[]).find(c=>String(c.name).toLowerCase()===name.toLowerCase()&&String(c.id)!==String(editId));
  if(duplicate){
    const old=editId?getCategoryById(editId):null;
    if(old&&!isProtectedMergeSourceCategory(old.name)){
      if(confirm(`Kategori "${duplicate.name}" sudah ada.\nGabungkan semua transaksi dari "${old.name}" ke "${duplicate.name}" lalu hapus "${old.name}"?`)){
        await mergeCategoryInto(old.id,duplicate.id);
      }
      return;
    }
    showToast('Kategori sudah ada');return;
  }
  let newlyCreatedId=null;
  try{
    if(editId){
      const old=getCategoryById(editId);const {error}=await supabaseClient.from('expense_categories').update({name,updated_at:new Date().toISOString()}).eq('owner_id',OWNER_ID).eq('id',Number(editId));
      if(error)throw error;
      await supabaseClient.from('transactions').update({category_name:name}).eq('owner_id',OWNER_ID).eq('category_id',Number(editId));
      newlyCreatedId=Number(editId);
      showToast(`Kategori ${old?old.name:''} diubah`);
    }else{
      const created=await insertExpenseCategory(name,(expenseCategories.length+1)*10);
      newlyCreatedId=created?.id||null;
      showToast('Kategori ditambahkan');
    }
    await loadExpenseCategories();resetCategoryForm();renderCategoryModal();renderCategorySelects(newlyCreatedId);render();
  }catch(e){showToast('Gagal simpan kategori: '+(e.message||e));}
}
async function deleteCategory(id){
  const c=getCategoryById(id);if(!c)return;
  if(String(c.name).toLowerCase()===DEFAULT_CATEGORY_NAME.toLowerCase()){showToast('Kategori Lainnya tidak bisa dihapus');return;}
  const def=getDefaultExpenseCategory();if(!def){showToast('Kategori Lainnya belum ada');return;}
  if(!confirm(`Hapus kategori "${c.name}"?\nTransaksi yang sudah memakai kategori ini akan dipindah ke "${def.name}".`))return;
  try{
    await supabaseClient.from('transactions').update({category_id:def.id,category_name:def.name}).eq('owner_id',OWNER_ID).eq('category_id',Number(id));
    const {error}=await supabaseClient.from('expense_categories').delete().eq('owner_id',OWNER_ID).eq('id',Number(id));
    if(error)throw error;
    await loadExpenseCategories();await loadTransactions();renderCategoryModal();renderCategorySelects();render();showToast('Kategori dihapus');
  }catch(e){showToast('Gagal hapus kategori: '+(e.message||e));}
}
function getExpenseCategoryName(t={}){
  if(!t||t.type!=='expense')return '';
  if(isCashDrawerAdjustmentTx(t))return CASH_DRAWER_MINUS_CATEGORY_NAME;
  if(isCashOut(t)){
    const type=getCashOutType(t);return type==='qris'?'Cash Out QRIS':type==='tabungan'?'Cash Out Tabungan':'Cash Out Lainnya';
  }
  if(isStockPurchaseTx(t))return STOCK_PURCHASE_CATEGORY_NAME;
  if(isGoldPurchaseTx(t))return GOLD_CATEGORY_NAME;
  if(isEmergencyFundTx(t))return EMERGENCY_CATEGORY_NAME;
  const byId=getCategoryById(t.category_id);if(byId)return byId.name;
  const stored=String(t.category_name||'').trim();if(stored)return stored;
  if(isOpsExpense(t))return OPS_CATEGORY_NAME;
  return DEFAULT_CATEGORY_NAME;
}
function getExpenseCategoryChip(t={}){
  if(!t||t.type!=='expense')return '';
  const name=getExpenseCategoryName(t);
  return `<span class="category-chip ${(isCashOut(t)||isStockPurchaseTx(t))?'':'redchip'}">${escapeHtml(name)}</span>`;
}

function isGoldPurchaseTx(t={}){
  const desc=String(t&&t.description||'');
  const cat=String(t&&t.category_name||'');
  return !!(t&&t.type==='expense'&&(desc.includes(GOLD_PREFIX)||cat.toLowerCase()===GOLD_CATEGORY_NAME.toLowerCase()));
}
function cleanGoldDesc(desc){
  return String(desc||'Emas')
    .replace(/\[SUMBER:DANA_DARURAT\]\s*/gi,'')
    .replace(/\[EMAS:(?:BELI|JUAL):[^\]]+\]\s*/gi,'')
    .replace(/\[(?:EF|GP):[^\]]+\]\s*/gi,'')
    .trim()||'Tabungan Emas';
}
function getGoldGramFromTx(t={}){
  const desc=String(t&&t.description||'');
  const m=desc.match(/\[EMAS:(?:BELI|JUAL):([0-9.,]+)GR/i);
  if(!m)return 0;
  return Number(String(m[1]).replace(',','.'))||0;
}
function getGoldAdminFeeFromTx(t={}){
  const desc=String(t&&t.description||'');
  const m=desc.match(/\|ADMIN:([0-9.,]+)/i);
  if(!m)return 0;
  return Math.round(Number(String(m[1]).replace(',','.'))||0);
}
function getGoldPurchaseAmountFromTx(t={}){
  const desc=String(t&&t.description||'');
  const explicit=desc.match(/\|EMAS:([0-9.,]+)/i);
  if(explicit)return Math.round(Number(String(explicit[1]).replace(',','.'))||0);
  const paid=Math.round(Number(t&&t.amount||0)||0);
  const admin=getGoldAdminFeeFromTx(t);
  if(admin>0&&paid>admin)return paid-admin;
  return paid;
}
function formatGoldGram(n){
  const val=Number(n||0);
  if(!Number.isFinite(val)||val<=0)return '0 gr';
  return new Intl.NumberFormat('id-ID',{minimumFractionDigits:0,maximumFractionDigits:4}).format(val)+' gr';
}
function getSavedManualGoldPrice(){
  try{return Number(localStorage.getItem(GOLD_MANUAL_PRICE_KEY)||0)||0}catch(e){return 0}
}
function saveManualGoldPrice(price){
  const n=Number(price||0);
  try{
    if(n>0)localStorage.setItem(GOLD_MANUAL_PRICE_KEY,String(Math.round(n)));
    else localStorage.removeItem(GOLD_MANUAL_PRICE_KEY);
  }catch(e){}
}
function buildGoldState(price,source,url='',extra={}){
  const p=Math.round(Number(price||0));
  if(!Number.isFinite(p)||p<=0)return null;
  return {price:p,buyback:Number(extra.buyback||0)||0,source:source||'Harga Emas',recordedDate:extra.recordedDate||'',updatedAt:new Date().toISOString(),cached:false,manual:!!extra.manual,isFallback:!!extra.isFallback,url:url||''};
}
function parseGoldNumber(value){
  if(typeof value==='number')return Number.isFinite(value)?value:0;
  const raw=String(value??'').trim();
  if(!raw)return 0;
  const hasJuta=/juta/i.test(raw);
  const hasRibu=/ribu/i.test(raw);
  const multiplier=hasJuta?1000000:(hasRibu?1000:1);
  const cleaned=raw.replace(/,/g,'.').replace(/[^0-9.-]/g,'');
  if(!cleaned)return 0;
  const dots=(cleaned.match(/\./g)||[]).length;
  const normalized=(dots>1&&!hasJuta&&!hasRibu)?cleaned.replace(/\./g,''):cleaned;
  const n=Number(normalized);
  return Number.isFinite(n)?n*multiplier:0;
}
function parsePegadaianProxyGold(json={},url=''){
  const fallback=json&&json.fallback?json.fallback:null;
  const item=Array.isArray(json.data)&&json.data[0]?json.data[0]:null;
  if(item){
    const weight=Number(item.weight||item.berat||item.gram||1)||1;
    const sell=parseGoldNumber(item.sellPrice??item.price??item.hargaJual??item.harga_jual??item.harga??item.beli_per_gram??0);
    const buybackRaw=parseGoldNumber(item.buybackPrice??item.buyPrice??item.hargaBeli??item.harga_beli??item.buyback??item.jual_per_gram??0);
    if(sell>0){
      return buildGoldState(weight>0?sell/weight:sell,'Pegadaian Tring',PEGADAIAN_GOLD_PAGE,{
        buyback:buybackRaw>0?Math.round(buybackRaw/(weight||1)):0,
        recordedDate:item.recordedDate||json.tanggal||json.recordedDate||json.timestamp||''
      });
    }
  }
  const beliGram=parseGoldNumber(json.beli_per_gram||json.harga_per_gram||(fallback&&fallback.beli_per_gram)||0);
  const jualGram=parseGoldNumber(json.jual_per_gram||(fallback&&fallback.jual_per_gram)||0);
  const beli001=parseGoldNumber(json.beli_001||(fallback&&fallback.beli_001)||0);
  const jual001=parseGoldNumber(json.jual_001||(fallback&&fallback.jual_001)||0);
  const price=beliGram>0?beliGram:(beli001>0?beli001*100:0);
  const buyback=jualGram>0?jualGram:(jual001>0?jual001*100:0);
  if(!price)return null;
  return buildGoldState(price,json.sumber||fallback?.sumber||'Pegadaian Tring',PEGADAIAN_GOLD_PAGE,{buyback,recordedDate:json.tanggal||json.recordedDate||json.timestamp||'',isFallback:Boolean(json.isFallback)});
}
function parseGoldSpotBackup(json={}){
  const price=parseGoldNumber(json.price||json.beli_per_gram||0);
  if(!Number.isFinite(price)||price<=100000)return null;
  const buyback=parseGoldNumber(json.jual_per_gram||0);
  return buildGoldState(price,json.source||json.sumber||'Spot Dunia 24K (Cadangan - goldprice.dev)','https://goldprice.dev/',{
    buyback:buyback>0?buyback:0,
    recordedDate:String(json.recordedDate||'').slice(0,10),
    isFallback:true
  });
}
function findPegadaianPriceNear(text,keywords=[]){
  const src=String(text||'').replace(/&nbsp;/gi,' ').replace(/\s+/g,' ');
  const keys=(keywords||[]).filter(Boolean);
  const money='(?:Rp\\s*)?[0-9][0-9.]{4,}(?:,[0-9]+)?';
  for(const key of keys){
    const safe=String(key).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const re1=new RegExp(safe+'.{0,180}?('+money+')','i');
    const m1=src.match(re1);
    if(m1){const n=parseGoldNumber(m1[1]);if(n>100000)return n;}
    const re2=new RegExp('('+money+').{0,180}?'+safe,'i');
    const m2=src.match(re2);
    if(m2){const n=parseGoldNumber(m2[1]);if(n>100000)return n;}
  }
  return 0;
}
function parsePegadaianOfficialText(text='',url=PEGADAIAN_GOLD_PAGE){
  const raw=String(text||'');
  if(!raw.trim())return null;
  // Kalau halaman/proxy mengembalikan JSON, tetap diperlakukan sebagai data Pegadaian.
  try{
    const json=JSON.parse(raw);
    const fromProxy=parsePegadaianProxyGold(json,url);
    if(fromProxy)return fromProxy;
    const data=Array.isArray(json.data)?json.data:(Array.isArray(json.prices)?json.prices:(Array.isArray(json)?json:[]));
    const row=data.find(x=>/tabungan|pegadaian|emas/i.test(String(x.displayName||x.source||x.materialType||x.material||x.type||'')))||data[0];
    if(row){
      const weight=Number(row.weight||row.berat||row.gram||1)||1;
      const sell=parseGoldNumber(row.sellPrice??row.price??row.hargaJual??row.harga_jual??row.harga??row.beli_per_gram??0);
      const buyback=parseGoldNumber(row.buybackPrice??row.buyPrice??row.hargaBeli??row.harga_beli??row.buyback??row.jual_per_gram??0);
      if(sell>0)return buildGoldState(weight>0?sell/weight:sell,'Pegadaian Resmi',PEGADAIAN_GOLD_PAGE,{buyback:buyback>0?Math.round(buyback/(weight||1)):0,recordedDate:row.recordedDate||row.date||row.updatedAt||row.timestamp||''});
    }
  }catch(e){}
  const withoutTags=raw
    .replace(/<script[\s\S]*?<\/script>/gi,' ')
    .replace(/<style[\s\S]*?<\/style>/gi,' ')
    .replace(/<[^>]+>/g,' ')
    .replace(/&amp;/g,'&')
    .replace(/&nbsp;/g,' ')
    .replace(/\s+/g,' ')
    .trim();
  const recorded=(withoutTags.match(/Update\s+([^|<]+?\d{4})/i)||raw.match(/Update\s+([^|<]+?\d{4})/i)||[])[1]||'';
  const price=
    findPegadaianPriceNear(withoutTags,['Harga Beli','Beli Tabungan','Beli Emas','Tabungan Emas','harga jual'])||
    findPegadaianPriceNear(raw,['beli_per_gram','harga_per_gram','hargaJual','sellPrice','price']);
  const buyback=
    findPegadaianPriceNear(withoutTags,['Harga Jual','Jual Tabungan','Jual Emas','Buyback','harga beli'])||
    findPegadaianPriceNear(raw,['jual_per_gram','hargaBeli','buybackPrice','buyPrice','buyback']);
  if(price>0)return buildGoldState(price,'Pegadaian Resmi',PEGADAIAN_GOLD_PAGE,{buyback:buyback>0?buyback:0,recordedDate:recorded});
  return null;
}
function addCacheBuster(url){
  const sep=String(url||'').includes('?')?'&':'?';
  return String(url||'')+sep+'_t='+Date.now();
}
function fetchGoldUrl(url,timeoutMs=10000){
  const opt={cache:'no-store'};
  const finalUrl=addCacheBuster(url);
  if(typeof AbortController==='undefined')return fetch(finalUrl,opt);
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),timeoutMs);
  return fetch(finalUrl,{...opt,signal:controller.signal}).finally(()=>clearTimeout(timer));
}
function restoreGoldPriceCache(){
  try{
    const cached=JSON.parse(localStorage.getItem(GOLD_PRICE_CACHE_KEY)||'null');
    if(cached&&Number(cached.price)>0){
      goldPriceState={...cached,cached:true,manual:false};
      return goldPriceState;
    }
  }catch(e){}
  const manual=getSavedManualGoldPrice();
  if(manual>0){
    goldPriceState=buildGoldState(manual,'Harga Manual','',{manual:true})||goldPriceState;
    return goldPriceState;
  }
  return null;
}
function saveGoldPriceCache(){
  try{
    if(Number(goldPriceState.price)>0&&!goldPriceState.manual){
      localStorage.setItem(GOLD_PRICE_CACHE_KEY,JSON.stringify(goldPriceState));
    }
  }catch(e){}
}
function getActiveGoldPrice(){
  const manualInput=Number($('goldManualPrice')?.value||0)||0;
  if(manualInput>0)return manualInput;
  const manualSaved=getSavedManualGoldPrice();
  if(manualSaved>0&&(!goldPriceState.price||goldPriceState.manual))return manualSaved;
  return Number(goldPriceState.price||0)||0;
}
async function fetchGoldPrice(){
  let lastErr=null;
  let allPegadaianFailed=false;
  for(const route of PEGADAIAN_GOLD_FETCH_ROUTES){
    try{
      const res=await fetchGoldUrl(route.url);
      const json=await res.json();
      if(route.kind==='pegadaian_proxy'&&json&&json.harga_tersedia===false){
        allPegadaianFailed=true;
        throw Object.assign(new Error(json.message||'Harga tidak tersedia. Semua sumber sedang tidak dapat diakses.'),{semua_gagal:true});
      }
      if(!res.ok)throw new Error('HTTP '+res.status);
      const picked=route.kind==='gold_spot_backup'?parseGoldSpotBackup(json):parsePegadaianProxyGold(json,route.url);
      if(picked&&picked.price>0){goldPriceState=picked;saveGoldPriceCache();return picked;}
      throw new Error(json?.error||json?.message||'Format harga emas tidak cocok');
    }catch(e){
      lastErr=e;
      console.warn(`Harga emas gagal dari ${route.label||route.url}:`,e);
    }
  }
  if(!allPegadaianFailed){
    const cached=restoreGoldPriceCache();
    if(cached&&cached.price)return cached;
  }
  throw lastErr||new Error('Harga emas Pegadaian & cadangan tidak tersedia');
}
async function refreshGoldPrice(showMsg=false){
  if(goldPriceBusy)return;
  goldPriceBusy=true;
  const st=$('goldPriceStatus');if(st)st.innerText='UPDATE';
  try{
    const picked=await fetchGoldPrice();
    renderGoldSection();
    if(showMsg){
      if(picked&&picked.isFallback){
        showToast('Pegadaian sedang gangguan — pakai cadangan '+String(picked.source||'Spot Dunia 24K'),5000);
      }else{
        showToast('Harga emas Pegadaian Tring berhasil direfresh');
      }
    }
  }catch(e){
    restoreGoldPriceCache();
    renderGoldSection();
    if(showMsg)showToast('Harga emas Pegadaian Tring gagal. Isi harga manual di tombol Beli. Detail: '+(e.message||e),6000);
  }finally{goldPriceBusy=false;}
}
function roundGoldGram(n){
  const v=Number(n||0);
  return Number.isFinite(v)?Math.round(v*10000)/10000:0;
}
function normalizeGoldRecord(r={}){
  const gram=roundGoldGram(r.gram??0);
  const price=roundRp(r.price_per_gram??r.pricePerGram??0);
  const goldAmount=roundRp(r.gold_amount??r.goldAmount??(price>0&&gram>0?gram*price:0));
  const adminFee=roundRp(r.admin_fee??r.adminFee??0);
  const totalPay=roundRp(r.total_payment??r.totalPayment??(r.entry_type==='sell'?Math.max(0,goldAmount-adminFee):goldAmount+adminFee));
  const entryType=String(r.entry_type||r.entryType||'buy').toLowerCase()==='sell'?'sell':'buy';
  const fundingSource=entryType==='sell'?'main':(String(r.funding_source||r.fundingSource||'main')==='emergency_fund'?'emergency_fund':'main');
  return {
    id:Number(r.id)||Date.now(),
    owner_id:r.owner_id||OWNER_ID,
    date:String(r.date||getLocalDateString()).slice(0,10),
    entry_type:entryType,
    funding_source:fundingSource,
    gram,
    price_per_gram:price,
    gold_amount:goldAmount,
    admin_fee:adminFee,
    total_payment:totalPay,
    description:String(r.description||''),
    linked_tx_id:Number(r.linked_tx_id??r.linkedTxId??0)||null,
    linked_emergency_id:Number(r.linked_emergency_id??r.linkedEmergencyId??0)||null,
    created_at:r.created_at||new Date().toISOString()
  };
}
function persistGoldLocal(rows=goldPurchases){
  try{localStorage.setItem(GOLD_LOCAL_BACKUP_KEY,JSON.stringify((rows||[]).map(normalizeGoldRecord)))}catch(e){}
}
function readGoldLocal(){
  try{return (JSON.parse(localStorage.getItem(GOLD_LOCAL_BACKUP_KEY)||'[]')||[]).map(normalizeGoldRecord)}catch(e){return[]}
}
async function loadGoldPurchases(){
  if(!supabaseClient){goldPurchases=readGoldLocal();goldTableReady=false;return goldPurchases}
  const {data,error}=await supabaseClient
    .from(GOLD_PURCHASES_TABLE)
    .select('*')
    .eq('owner_id',OWNER_ID)
    .order('date',{ascending:false})
    .order('id',{ascending:false});
  if(error){
    if(isMissingTableError(error)){
      goldTableReady=false;
      goldPurchases=[];
      return goldPurchases;
    }
    const backup=readGoldLocal();
    if(backup.length){goldPurchases=backup;return goldPurchases}
    throw error;
  }
  goldTableReady=true;
  goldPurchases=(data||[]).map(normalizeGoldRecord);
  persistGoldLocal(goldPurchases);
  return goldPurchases;
}
async function insertGoldPurchaseEntry(entry){
  const norm=normalizeGoldRecord(entry);
  const payload={
    id:norm.id,
    owner_id:OWNER_ID,
    date:norm.date,
    entry_type:norm.entry_type,
    funding_source:norm.funding_source,
    gram:norm.gram,
    price_per_gram:norm.price_per_gram,
    gold_amount:norm.gold_amount,
    admin_fee:norm.admin_fee,
    total_payment:norm.total_payment,
    description:norm.description,
    linked_tx_id:norm.linked_tx_id,
    linked_emergency_id:norm.linked_emergency_id
  };
  const {error}=await supabaseClient.from(GOLD_PURCHASES_TABLE).insert(payload);
  if(error)throw error;
  goldPurchases=[norm,...(goldPurchases||[]).filter(x=>Number(x.id)!==Number(norm.id))];
  persistGoldLocal(goldPurchases);
  return norm;
}
async function deleteGoldPurchaseEntryById(id){
  const {error}=await supabaseClient.from(GOLD_PURCHASES_TABLE).delete().eq('owner_id',OWNER_ID).eq('id',Number(id));
  if(error)throw error;
  goldPurchases=(goldPurchases||[]).filter(x=>Number(x.id)!==Number(id));
  persistGoldLocal(goldPurchases);
}
function getGoldSummary(){
  if(goldTableReady){
    const all=(goldPurchases||[]).map(normalizeGoldRecord);
    const buyRows=all.filter(r=>r.entry_type!=='sell');
    const sellRows=all.filter(r=>r.entry_type==='sell');
    const totalBoughtGram=roundGoldGram(buyRows.reduce((s,r)=>s+Number(r.gram||0),0));
    const totalSoldGram=roundGoldGram(sellRows.reduce((s,r)=>s+Number(r.gram||0),0));
    const remainingGram=Math.max(0,roundGoldGram(totalBoughtGram-totalSoldGram));
    const totalAmount=roundRp(buyRows.reduce((s,r)=>s+Number(r.gold_amount||0),0));
    const totalPaidAll=roundRp(buyRows.reduce((s,r)=>s+Number(r.total_payment||0),0));
    const totalPaidMain=roundRp(buyRows.filter(r=>r.funding_source!=='emergency_fund').reduce((s,r)=>s+Number(r.total_payment||0),0));
    const totalPaidEmergency=roundRp(buyRows.filter(r=>r.funding_source==='emergency_fund').reduce((s,r)=>s+Number(r.total_payment||0),0));
    const totalSoldAmount=roundRp(sellRows.reduce((s,r)=>s+Number(r.total_payment||0),0));
    return {rows:all,buyRows,sellRows,totalBoughtGram,totalSoldGram,remainingGram,totalGram:remainingGram,totalAmount,totalPaid:totalPaidMain,totalPaidAll,totalPaidMain,totalPaidEmergency,totalSoldAmount};
  }
  const rows=(transactions||[]).filter(isGoldPurchaseTx);
  const totalAmount=rows.reduce((s,t)=>s+getGoldPurchaseAmountFromTx(t),0);
  const totalPaidAll=rows.reduce((s,t)=>s+Number(t.amount||0),0);
  const totalPaidMain=rows.filter(t=>!isEmergencyFundedTx(t)).reduce((s,t)=>s+Number(t.amount||0),0);
  const totalPaidEmergency=rows.filter(isEmergencyFundedTx).reduce((s,t)=>s+Number(t.amount||0),0);
  const totalBoughtGram=roundGoldGram(rows.reduce((s,t)=>s+getGoldGramFromTx(t),0));
  return {rows:[],buyRows:[],sellRows:[],totalBoughtGram,totalSoldGram:0,remainingGram:totalBoughtGram,totalGram:totalBoughtGram,totalAmount,totalPaid:totalPaidMain,totalPaidAll,totalPaidMain,totalPaidEmergency,totalSoldAmount:0};
}
function renderGoldSection(){
  const state=goldPriceState&&Number(goldPriceState.price)>0?goldPriceState:restoreGoldPriceCache();
  const summary=getGoldSummary();
  const priceEl=$('goldPricePerGram'),infoEl=$('goldPriceInfo'),statusEl=$('goldPriceStatus');
  if(priceEl)priceEl.innerText=state&&state.price?formatRupiah(state.price):'Belum ada harga';
  if(infoEl){
    if(state&&state.price){
      const date=String(state.recordedDate||state.updatedAt||'').slice(0,10);
      const mode=state.manual?'Manual':(state.cached?'Cache terakhir':(state.isFallback?'Cadangan':'Realtime'));
      infoEl.innerText=`${mode} · ${state.source||'Harga Emas'}${date?' · '+date:''}`;
    }else infoEl.innerText='Klik Refresh atau isi harga manual saat Beli';
  }
  if(statusEl){
    statusEl.innerText=state&&state.price?(state.manual?'MANUAL':(state.cached?'CACHE':(state.isFallback?'CADANGAN':'LIVE'))):'OFF';
  }
  const activePrice=getActiveGoldPrice();
  const remainingGram=Number(summary.remainingGram||0);
  const realtimeValue=activePrice>0&&remainingGram>0?roundRp(remainingGram*activePrice):0;
  if($('goldHeroSummary')){
    $('goldHeroSummary').innerText=goldTableReady
      ? `Sisa: ${formatGoldGram(remainingGram)} · Nilai realtime ${activePrice>0?formatRupiah(realtimeValue):'menunggu harga'}`
      : 'Tabel gold_purchases belum dibuat di Supabase — jalankan SQL dulu';
  }
  if($('goldCurrentGram'))$('goldCurrentGram').innerText=formatGoldGram(remainingGram);
  if($('goldRealtimeValue'))$('goldRealtimeValue').innerText=formatRupiah(realtimeValue);
  if($('goldRemainGramHist'))$('goldRemainGramHist').innerText=formatGoldGram(remainingGram);
  if($('goldRealtimeValueHist'))$('goldRealtimeValueHist').innerText=formatRupiah(realtimeValue);
  if($('goldTotalGram'))$('goldTotalGram').innerText=`${formatGoldGram(summary.totalBoughtGram)} / ${formatGoldGram(summary.totalSoldGram)}`;
  if($('goldTotalAmount'))$('goldTotalAmount').innerText=formatRupiah(summary.totalAmount);
  if($('goldTotalPaid'))$('goldTotalPaid').innerText=formatRupiah(summary.totalPaidMain);
  if($('goldTotalSoldAmount'))$('goldTotalSoldAmount').innerText=formatRupiah(summary.totalSoldAmount);
  if($('goldGramCalcInfo')){
    const efNote=summary.totalPaidEmergency>0?` · Beli pakai Dana Darurat: ${formatRupiah(summary.totalPaidEmergency)}`:'';
    $('goldGramCalcInfo').innerText=activePrice>0
      ? `Sisa ${formatGoldGram(remainingGram)} × ${formatRupiah(activePrice)} = ${formatRupiah(realtimeValue)}${efNote}`
      : `Sisa emas = ${formatGoldGram(remainingGram)}. Nilai realtime menunggu harga emas terbaru.${efNote}`;
  }
  if($('goldManualPrice')&&state&&state.manual&&!$('goldManualPrice').value)$('goldManualPrice').value=String(Math.round(state.price));
  if($('goldBuyPricePerGram'))$('goldBuyPricePerGram').innerText=activePrice?formatRupiah(activePrice):'Rp 0';
  if($('goldBuyPriceInfo'))$('goldBuyPriceInfo').innerText=activePrice?`Harga ${formatRupiah(activePrice)} / gram`:'Harga emas belum tersedia';
  if($('goldBuySource')){
    if(activePrice&&Number($('goldManualPrice')?.value||0)>0)$('goldBuySource').innerText='Sumber: Harga manual kamu';
    else $('goldBuySource').innerText=state&&state.price?`Sumber: ${state.source||'-'}${state.cached?' (cache terakhir)':''}${state.manual?' (manual)':''}`:'Sumber: -';
  }
  updateGoldBuyPreview();
}
function normalizeKasIdxTicker(raw){
  const clean=String(raw||'').trim().toUpperCase().replace(/[^A-Z0-9.]/g,'');
  if(!clean)return '';
  return clean.includes('.')?clean:`${clean}.JK`;
}
function restoreStockWatchlistState(){
  try{
    const savedList=JSON.parse(localStorage.getItem(STOCK_WATCHLIST_KEY)||'null');
    if(Array.isArray(savedList)&&savedList.length){
      stockWatchlistState.tickers=[...new Set(savedList.map(normalizeKasIdxTicker).filter(Boolean))].slice(0,6);
    }
  }catch(e){}
  if(!stockWatchlistState.tickers.length)stockWatchlistState.tickers=['BRIS.JK'];
  try{
    const cached=JSON.parse(localStorage.getItem(STOCK_QUOTES_CACHE_KEY)||'null');
    if(cached&&cached.items&&typeof cached.items==='object'){
      stockWatchlistState.items=cached.items;
      stockWatchlistState.updatedAtMs=Number(cached.updatedAtMs||0);
      stockWatchlistState.cached=true;
    }
  }catch(e){}
}
function saveStockWatchlistState(){
  try{
    localStorage.setItem(STOCK_WATCHLIST_KEY,JSON.stringify(stockWatchlistState.tickers));
    localStorage.setItem(STOCK_QUOTES_CACHE_KEY,JSON.stringify({items:stockWatchlistState.items,updatedAtMs:stockWatchlistState.updatedAtMs}));
  }catch(e){}
}
function renderStockWatchSection(){
  const primaryTicker=stockWatchlistState.tickers[0]||'BRIS.JK';
  const primary=stockWatchlistState.items[primaryTicker]||Object.values(stockWatchlistState.items||{}).find(x=>x&&x.ok);
  const priceEl=$('stockPrimaryPrice'),metaEl=$('stockPrimaryMeta'),stEl=$('stockWatchStatus'),listEl=$('stockWatchList'),updEl=$('stockWatchUpdatedInfo');
  if(priceEl){
    priceEl.innerText=primary&&primary.price?formatRupiah(primary.price):'Belum ada data';
  }
  if(metaEl){
    if(primary&&primary.ok){
      const ch=Number(primary.change||0),pct=Number(primary.changePercent||0);
      const sign=ch>0?'+':'';
      const arrow=ch>0?'▲':(ch<0?'▼':'•');
      metaEl.innerText=`${primary.symbol} · ${arrow} ${sign}${pct.toFixed(2)}% (${sign}${Math.round(ch)}) · ${primary.name}`;
      metaEl.style.color=ch>0?'#047857':(ch<0?'#dc2626':'#047857');
    }else{
      metaEl.innerText=`${primaryTicker} · Ketuk Refresh Saham untuk memuat`;
    }
  }
  if(stEl&&!stockWatchlistState.busy){
    stEl.innerText=primary&&primary.ok?(stockWatchlistState.cached?'CACHE':'LIVE'):'IDX';
  }
  if(updEl){
    const dt=stockWatchlistState.updatedAtMs?new Date(stockWatchlistState.updatedAtMs).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'}):'-';
    updEl.innerText=`Sumber: Yahoo Finance (IDX) · Update ${dt}`;
  }
  if(listEl){
    listEl.innerHTML=stockWatchlistState.tickers.map(sym=>{
      const q=stockWatchlistState.items[sym];
      const canDel=stockWatchlistState.tickers.length>1;
      const delBtn=canDel?`<button type="button" onclick="removeIdxWatchTicker('${escapeHtml(sym)}')" style="border:none;background:rgba(239,68,68,.12);color:#dc2626;border-radius:8px;padding:3px 7px;font-size:11px;font-weight:800;cursor:pointer">×</button>`:'';
      if(!q||!q.ok){
        return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;background:rgba(255,255,255,.78);border:1px solid #a7f3d0;border-radius:12px;padding:9px 10px"><div><b style="font-size:13px;color:#065f46">${escapeHtml(sym)}</b><div class="small" style="color:#64748b">${escapeHtml(q?.error||'Menunggu data...')}</div></div>${delBtn}</div>`;
      }
      const ch=Number(q.change||0),pct=Number(q.changePercent||0);
      const sign=ch>0?'+':'';
      const badgeColor=ch>0?'#047857':(ch<0?'#dc2626':'#475569');
      const badgeBg=ch>0?'rgba(16,185,129,.14)':(ch<0?'rgba(239,68,68,.14)':'rgba(100,116,139,.12)');
      return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;background:rgba(255,255,255,.84);border:1px solid #a7f3d0;border-radius:12px;padding:9px 10px">
        <div style="min-width:0;flex:1">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <b style="font-size:13px;color:#065f46">${escapeHtml(q.shortCode||q.symbol)}</b>
            <span style="font-size:10.5px;padding:2px 7px;border-radius:999px;font-weight:800;background:${badgeBg};color:${badgeColor}">${sign}${pct.toFixed(2)}% (${sign}${Math.round(ch)})</span>
          </div>
          <div class="small" style="color:#475569;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(q.name)} · Range ${Math.round(q.dayLow||q.price)}–${Math.round(q.dayHigh||q.price)}</div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0">
          <b class="num" style="font-size:13.5px;color:#065f46">${formatRupiah(q.price)}</b>
          ${delBtn}
        </div>
      </div>`;
    }).join('');
  }
}
async function refreshStockWatchlist(showMsg=false){
  if(stockWatchlistState.busy)return;
  stockWatchlistState.busy=true;
  const stEl=$('stockWatchStatus');
  if(stEl)stEl.innerText='UPDATE';
  try{
    const syms=stockWatchlistState.tickers.join(',')||'BRIS.JK';
    const res=await fetchGoldUrl(`${IDX_STOCK_API}?symbols=${encodeURIComponent(syms)}`,8000);
    const json=await res.json().catch(()=>null);
    if(!res.ok||!json||!json.ok||!Array.isArray(json.items))throw new Error(json?.error||'Gagal memuat saham IDX');
    json.items.forEach(it=>{if(it&&it.symbol)stockWatchlistState.items[it.symbol]=it;});
    stockWatchlistState.updatedAtMs=Number(json.updatedAtMs||Date.now());
    stockWatchlistState.cached=false;
    saveStockWatchlistState();
    renderStockWatchSection();
    if(showMsg)showToast('Harga saham IDX berhasil direfresh');
  }catch(e){
    console.warn('Refresh saham IDX gagal:',e);
    renderStockWatchSection();
    if(showMsg)showToast('Gagal refresh saham IDX: '+(e.message||e),4500);
  }finally{
    stockWatchlistState.busy=false;
    renderStockWatchSection();
  }
}
function addIdxWatchTicker(){
  const inp=$('stockAddTickerInput');
  const sym=normalizeKasIdxTicker(inp?.value||'');
  if(!sym)return showToast('Isi kode saham IDX dulu, misal BRIS atau BBRI');
  if(!stockWatchlistState.tickers.includes(sym)){
    if(stockWatchlistState.tickers.length>=6)return showToast('Maksimal 6 kode saham di watchlist');
    stockWatchlistState.tickers.push(sym);
    saveStockWatchlistState();
  }
  if(inp)inp.value='';
  renderStockWatchSection();
  refreshStockWatchlist(true);
}
function removeIdxWatchTicker(sym){
  if(stockWatchlistState.tickers.length<=1)return showToast('Minimal sisakan 1 kode saham');
  stockWatchlistState.tickers=stockWatchlistState.tickers.filter(x=>x!==sym);
  saveStockWatchlistState();
  renderStockWatchSection();
}
function getGoldMinGram(){return 0.01}
function getGoldPresetValues(){
  if(goldBuyMode==='rupiah')return [100000,250000,500000,1000000];
  return [0.01,0.1,0.5,1];
}
function formatGoldInputValue(value,mode=goldBuyMode){
  const n=Number(value||0);
  if(!n)return '';
  if(mode==='rupiah')return String(Math.round(n));
  return String(n).replace(/0+$/,'').replace(/\.$/,'');
}
function renderGoldBuyMode(){
  const isRp=goldBuyMode==='rupiah';
  const label=$('goldBuyMainLabel'),input=$('goldBuyValue'),btnRp=$('goldModeRupiah'),btnGr=$('goldModeGram'),note=$('goldBuyMinNote');
  if(btnRp)btnRp.classList.toggle('active',isRp);
  if(btnGr)btnGr.classList.toggle('active',!isRp);
  if(label)label.innerText=isRp?'Nominal Pembelian':'Berat emas';
  if(input){
    input.placeholder=isRp?'100000':'0,1';
    input.step=isRp?'1000':'0.0001';
    input.inputMode=isRp?'numeric':'decimal';
  }
  if(note)note.innerText=isRp?'Nominal akan otomatis dihitung menjadi gram emas':'Minimal pembelian 0,0100 gr';
  renderGoldQuickPresets();
  updateGoldBuyPreview();
}
function renderGoldQuickPresets(){
  const grid=$('goldPresetGrid');if(!grid)return;
  const vals=getGoldPresetValues();
  grid.innerHTML=vals.map(v=>{
    const label=goldBuyMode==='rupiah'?formatRupiah(v):formatGoldGram(v);
    return `<button type="button" class="gold-preset-btn" data-gold-preset="${v}" onclick="applyGoldPreset(${v})">${label}</button>`;
  }).join('');
}
function setGoldPresetActive(value){
  document.querySelectorAll('[data-gold-preset]').forEach(btn=>{
    const v=Number(btn.getAttribute('data-gold-preset')||0);
    btn.classList.toggle('active',Math.abs(v-Number(value||0))<0.00001);
  });
}
function setGoldBuyMode(mode){
  const oldMode=goldBuyMode;
  goldBuyMode=mode==='rupiah'?'rupiah':'gram';
  const input=$('goldBuyValue');
  const price=Number(getActiveGoldPrice()||0);
  if(input&&price>0&&oldMode!==goldBuyMode){
    const current=Number(input.value||0)||0;
    if(current>0){
      if(goldBuyMode==='rupiah')input.value=String(Math.round(current*price));
      else input.value=String((current/price).toFixed(4)).replace(/0+$/,'').replace(/\.$/,'');
    }
  }
  handleGoldBuyValueInput(false);
  renderGoldBuyMode();
}
function applyGoldPreset(value){
  const input=$('goldBuyValue');
  if(input)input.value=formatGoldInputValue(value,goldBuyMode);
  handleGoldBuyValueInput();
  setGoldPresetActive(value);
}
function handleGoldBuyValueInput(markPreset=true){
  const price=Number(getActiveGoldPrice()||0);
  const val=Number($('goldBuyValue')?.value||0)||0;
  let gram=0,amount=0;
  if(goldBuyMode==='rupiah'){
    amount=Math.round(val);
    gram=price>0&&amount>0?amount/price:0;
  }else{
    gram=val;
    amount=price>0&&gram>0?Math.round(gram*price):0;
  }
  if($('goldBuyGram'))$('goldBuyGram').value=gram>0?String(gram):'';
  if($('goldBuyNominal'))$('goldBuyNominal').value=amount>0?String(amount):'';
  if(markPreset)setGoldPresetActive(val);
  updateGoldBuyPreview();
}
function openGoldBuyModal(opts={}){
  const main=$('goldBuyValue'),gram=$('goldBuyGram'),nom=$('goldBuyNominal'),manual=$('goldManualPrice'),prev=$('goldBuyPreview'),nomPrev=$('goldBuyNominalPreview'),fsEl=$('goldFundingSource');
  goldBuyMode='gram';
  if(main)main.value='';if(gram)gram.value='';if(nom)nom.value='';if(nomPrev)nomPrev.innerText='';
  if(fsEl)fsEl.value=opts&&opts.fundingSource==='emergency_fund'?'emergency_fund':'main';
  if(manual){
    const saved=getSavedManualGoldPrice();
    manual.value=saved>0?String(saved):'';
  }
  if(prev)prev.innerText='Isi gram atau nominal untuk hitung otomatis.';
  renderGoldSection();renderGoldBuyMode();
  $('goldBuyModal').classList.remove('hidden');
  if(!goldPriceState.price||goldPriceState.manual)refreshGoldPrice(false).then(()=>{renderGoldBuyMode();handleGoldBuyValueInput(false);}).catch(()=>{});
  setTimeout(()=>{if(main)main.focus();},80);
}
function openEmergencyGoldBuyModal(){
  closeEmergencyFundHistoryModal();
  openGoldBuyModal({fundingSource:'emergency_fund'});
}
function closeGoldBuyModal(){$('goldBuyModal').classList.add('hidden')}
function handleGoldManualPriceInput(){
  const manual=Number($('goldManualPrice')?.value||0)||0;
  if(manual>0){saveManualGoldPrice(manual);goldPriceState=buildGoldState(manual,'Harga Manual','',{manual:true})||goldPriceState;}
  else saveManualGoldPrice(0);
  renderGoldSection();
  handleGoldBuyValueInput(false);
}
function syncGoldBuyFromGram(){
  if(goldBuySyncing)return;goldBuySyncing=true;
  goldBuyMode='gram';
  const gram=Number($('goldBuyGram')?.value||0);
  if($('goldBuyValue'))$('goldBuyValue').value=gram>0?formatGoldInputValue(gram,'gram'):'';
  goldBuySyncing=false;handleGoldBuyValueInput(false);renderGoldBuyMode();
}
function syncGoldBuyFromNominal(){
  if(goldBuySyncing)return;goldBuySyncing=true;
  goldBuyMode='rupiah';
  const nominal=Number($('goldBuyNominal')?.value||0);
  if($('goldBuyValue'))$('goldBuyValue').value=nominal>0?String(Math.round(nominal)):'';
  goldBuySyncing=false;handleGoldBuyValueInput(false);renderGoldBuyMode();
}
function updateGoldBuyPreview(){
  const price=Number(getActiveGoldPrice()||0),gram=Number($('goldBuyGram')?.value||0),nominal=Number($('goldBuyNominal')?.value||0);
  const fundingSource=$('goldFundingSource')?.value==='emergency_fund'?'emergency_fund':'main';
  const efBalance=getEmergencyFundTotalSavedAll();
  const amount=nominal>0?Math.round(nominal):(price>0&&gram>0?Math.round(gram*price):0);
  const adminFee=amount>0?GOLD_ADMIN_FEE:0;
  const totalPayment=amount+adminFee;
  const finalGram=gram>0?gram:(price>0&&amount>0?amount/price:0);
  const prev=$('goldBuyPreview'),nomPrev=$('goldBuyNominalPreview'),converted=$('goldBuyConverted'),total=$('goldTotalPaymentPreview'),fee=$('goldAdminFeePreview'),balNote=$('goldFundingBalanceNote');
  if(nomPrev)nomPrev.innerText=amount?formatRupiah(amount):'';
  if(fee)fee.innerText=formatRupiah(GOLD_ADMIN_FEE);
  if(total)total.innerText=amount?formatRupiah(totalPayment):'Rp 0';
  if(balNote){
    if(fundingSource==='emergency_fund'){
      const kurang=totalPayment>efBalance;
      balNote.style.color=kurang?'var(--red)':'var(--blue)';
      balNote.innerText=`Saldo Dana Darurat tersedia: ${formatRupiah(efBalance)}${kurang?` (KURANG ${formatRupiah(totalPayment-efBalance)})`:' · Tidak memotong Saldo Bersih / Laba'}`;
    }else{
      balNote.style.color='var(--ink2)';
      balNote.innerText='Akan memotong Kas Utama (Saldo Bersih & Laba).';
    }
  }
  if(converted){
    if(goldBuyMode==='rupiah')converted.innerText=`Berat emas ${finalGram?formatGoldGram(finalGram):'0 gr'}`;
    else converted.innerText=`Nominal Pembelian ${amount?formatRupiah(amount):'Rp 0'}`;
  }
  if(prev){
    if(!price)prev.innerText='Harga emas belum tersedia. Refresh harga atau isi harga manual / gram.';
    else if(!amount)prev.innerText=`Isi gram atau nominal. Setiap pembelian otomatis kena biaya admin ${formatRupiah(GOLD_ADMIN_FEE)}.`;
    else if(finalGram<getGoldMinGram())prev.innerText=`Minimal pembelian ${formatGoldGram(getGoldMinGram())}. Saat ini ${formatGoldGram(finalGram)}.`;
    else if(fundingSource==='emergency_fund')prev.innerText=`Akan beli ${formatGoldGram(finalGram)} (${formatRupiah(amount)} + admin ${formatRupiah(GOLD_ADMIN_FEE)} = ${formatRupiah(totalPayment)}) dari Dana Darurat. Tetap muncul di Riwayat, TIDAK memotong Kas/Laba.`;
    else prev.innerText=`Akan beli ${formatGoldGram(finalGram)} senilai ${formatRupiah(amount)} + admin ${formatRupiah(GOLD_ADMIN_FEE)}. Total terpotong Kas Utama ${formatRupiah(totalPayment)}.`;
  }
}
async function getGoldExpenseCategory(){
  await loadExpenseCategories().catch(()=>{});
  let cat=getCategoryByName(GOLD_CATEGORY_NAME);
  if(!cat){
    await insertExpenseCategory(GOLD_CATEGORY_NAME,5);
    await loadExpenseCategories();
    cat=getCategoryByName(GOLD_CATEGORY_NAME);
  }
  return cat||getDefaultExpenseCategory();
}
async function saveGoldPurchase(){
  handleGoldBuyValueInput(false);
  const price=Number(getActiveGoldPrice()||0);
  const gramInput=Number($('goldBuyGram')?.value||0);
  const nominalInput=Number($('goldBuyNominal')?.value||0);
  const fundingSource=$('goldFundingSource')?.value==='emergency_fund'?'emergency_fund':'main';
  const goldAmount=Math.round(nominalInput>0?nominalInput:(price>0&&gramInput>0?gramInput*price:0));
  const adminFee=goldAmount>0?GOLD_ADMIN_FEE:0;
  const totalPayment=goldAmount+adminFee;
  const gram=roundGoldGram(gramInput>0?gramInput:(price>0&&goldAmount>0?goldAmount/price:0));
  if(!price){showToast('Harga emas belum tersedia. Klik Refresh atau isi harga manual / gram.');return;}
  if(!goldAmount||goldAmount<=0){showToast('Isi gram atau nominal emas dulu');return;}
  if(gram<getGoldMinGram()){showToast('Minimal pembelian emas 0,0100 gr');return;}
  if(!goldTableReady){await loadGoldPurchases().catch(()=>{});}
  if(!goldTableReady){showToast('Tabel gold_purchases belum ada di Supabase. Jalankan file SQL dulu.',6000);return;}
  if(fundingSource==='emergency_fund'){
    if(!emergencyFundTableReady){await loadEmergencyFundHistory().catch(()=>{});}
    if(!emergencyFundTableReady){showToast('Tabel emergency_fund_entries belum ada di Supabase. Jalankan file SQL dulu.',6000);return;}
    const efBal=getEmergencyFundTotalSavedAll();
    if(totalPayment>efBal){showToast(`Saldo Dana Darurat cuma ${formatRupiah(efBal)}, kurang untuk ${formatRupiah(totalPayment)}`,5000);return;}
  }
  const manualNow=Number($('goldManualPrice')?.value||0)||0;
  if(manualNow>0){saveManualGoldPrice(manualNow);goldPriceState=buildGoldState(manualNow,'Harga Manual','',{manual:true})||goldPriceState;}
  const baseId=Date.now()+88;
  const goldId=baseId;
  const txId=baseId+1;
  const emId=fundingSource==='emergency_fund'?(baseId+2):null;
  const today=getLocalDateString();
  let goldInserted=false,emInserted=false;
  try{
    const cat=await getGoldExpenseCategory();
    const baseNote=`Beli emas ${formatGoldGram(gram)} · emas ${formatRupiah(goldAmount)} · admin ${formatRupiah(adminFee)} · total ${formatRupiah(totalPayment)}`;
    await insertGoldPurchaseEntry({
      id:goldId,
      date:today,
      entry_type:'buy',
      funding_source:fundingSource,
      gram,
      price_per_gram:Math.round(price),
      gold_amount:goldAmount,
      admin_fee:adminFee,
      total_payment:totalPayment,
      description:baseNote,
      linked_tx_id:txId,
      linked_emergency_id:emId
    });
    goldInserted=true;
    if(emId){
      await insertEmergencyFundEntry({
        id:emId,
        date:today,
        kind:'out',
        amount:totalPayment,
        month_key:today.slice(0,7),
        cutoff_date:'',
        is_auto_target:false,
        target_type:'gold',
        description:baseNote,
        linked_tx_id:txId,
        linked_gold_id:goldId
      });
      emInserted=true;
    }
    const prefixFunded=fundingSource==='emergency_fund'?EMERGENCY_FUNDED_PREFIX:'';
    const metaTags=`${emId?`|EF:${emId}`:''}|GP:${goldId}`;
    const desc=`${prefixFunded}${GOLD_PREFIX}${Number(gram||0).toFixed(4)}GR@${Math.round(price)}|ADMIN:${adminFee}|EMAS:${goldAmount}${metaTags}] ${baseNote}`;
    await saveTransaction({id:txId,date:today,description:desc,amount:totalPayment,type:'expense',category_id:cat?Number(cat.id):null,category_name:GOLD_CATEGORY_NAME});
    await Promise.all([loadTransactions(),loadGoldPurchases(),loadEmergencyFundHistory()]);
    render();renderCashFisik();renderGoldSection();
    closeGoldBuyModal();
    if(fundingSource==='emergency_fund'){
      showToast(`Beli emas pakai Dana Darurat tersimpan: ${formatGoldGram(gram)} (${formatRupiah(totalPayment)}). Dana Darurat berkurang, Kas/Laba aman.`);
    }else{
      showToast(`Beli emas tersimpan: ${formatGoldGram(gram)} / ${formatRupiah(goldAmount)} + admin ${formatRupiah(adminFee)}. Saldo Bersih berkurang ${formatRupiah(totalPayment)}.`);
    }
  }catch(e){
    if(emInserted){try{await deleteEmergencyFundEntryById(emId);}catch(_){}}
    if(goldInserted){try{await deleteGoldPurchaseEntryById(goldId);}catch(_){}}
    showToast('Gagal simpan beli emas: '+(e.message||e),6000);
  }
}

function getActiveGoldSellPrice(){
  const manual=Number($('goldSellManualPrice')?.value||0)||0;
  if(manual>0)return Math.round(manual);
  if(goldPriceState&&Number(goldPriceState.buyback)>0)return Math.round(Number(goldPriceState.buyback));
  return Math.round(Number(getActiveGoldPrice()||0));
}
function renderGoldSellQuickPresets(){
  const grid=$('goldSellPresetGrid');if(!grid)return;
  const remain=Number(getGoldSummary().remainingGram||0);
  if(goldSellMode==='rupiah'){
    const vals=[100000,250000,500000,1000000];
    grid.innerHTML=vals.map(v=>`<button type="button" class="gold-preset-btn" onclick="applyGoldSellPreset(${v})">${formatRupiah(v)}</button>`).join('');
  }else{
    const vals=[0.01,0.1,0.5,remain].filter((v,i,arr)=>v>0&&arr.findIndex(x=>Math.abs(x-v)<0.00005)===i);
    grid.innerHTML=vals.map(v=>{
      const isAll=Math.abs(v-remain)<0.00005&&remain>0;
      return `<button type="button" class="gold-preset-btn" onclick="applyGoldSellPreset(${v})">${isAll?`Semua (${formatGoldGram(v)})`:formatGoldGram(v)}</button>`;
    }).join('');
  }
}
function setGoldSellMode(mode){
  const oldMode=goldSellMode;
  goldSellMode=mode==='rupiah'?'rupiah':'gram';
  const input=$('goldSellValue');
  const price=getActiveGoldSellPrice();
  if(input&&price>0&&oldMode!==goldSellMode){
    const current=Number(input.value||0)||0;
    if(current>0){
      if(goldSellMode==='rupiah')input.value=String(Math.round(current*price));
      else input.value=formatGoldInputValue(roundGoldGram(current/price),'gram');
    }
  }
  renderGoldSellModal();
  handleGoldSellValueInput();
}
function applyGoldSellPreset(value){
  const input=$('goldSellValue');
  if(input)input.value=formatGoldInputValue(value,goldSellMode);
  handleGoldSellValueInput();
}
function handleGoldSellValueInput(){
  const price=getActiveGoldSellPrice();
  const val=Number($('goldSellValue')?.value||0)||0;
  let gram=0,gross=0;
  if(goldSellMode==='rupiah'){
    gross=Math.round(val);
    gram=price>0&&gross>0?roundGoldGram(gross/price):0;
  }else{
    gram=roundGoldGram(val);
    gross=price>0&&gram>0?Math.round(gram*price):0;
  }
  if($('goldSellGram'))$('goldSellGram').value=gram>0?String(gram):'';
  if($('goldSellGrossNominal'))$('goldSellGrossNominal').value=gross>0?String(gross):'';
  updateGoldSellPreview();
}
function updateGoldSellPreview(){
  const summary=getGoldSummary();
  const remain=Number(summary.remainingGram||0);
  const price=getActiveGoldSellPrice();
  const gram=roundGoldGram($('goldSellGram')?.value||0);
  const gross=Math.round(Number($('goldSellGrossNominal')?.value||0)||(price>0&&gram>0?gram*price:0));
  const fee=Math.max(0,Math.round(Number($('goldSellAdminFee')?.value||0)||0));
  const net=Math.max(0,gross-fee);
  const conv=$('goldSellConverted'),prev=$('goldSellPreview'),tot=$('goldSellTotalReceivePreview');
  if($('goldSellAvailableGram'))$('goldSellAvailableGram').innerText=formatGoldGram(remain);
  if($('goldSellPricePerGram'))$('goldSellPricePerGram').innerText=price?formatRupiah(price):'Rp 0';
  if($('goldSellSource')){
    const hasBuyback=goldPriceState&&Number(goldPriceState.buyback)>0&&!Number($('goldSellManualPrice')?.value||0);
    $('goldSellSource').innerText=Number($('goldSellManualPrice')?.value||0)>0
      ?'Sumber: Harga jual manual'
      :`Sumber: ${goldPriceState.source||'Harga Emas'}${hasBuyback?' (Harga Buyback)':''}`;
  }
  if(conv){
    conv.innerText=goldSellMode==='rupiah'
      ? `Setara berat ${gram?formatGoldGram(gram):'0 gr'}`
      : `Perkiraan hasil ${gross?formatRupiah(gross):'Rp 0'}`;
  }
  if(tot)tot.innerText=net?formatRupiah(net):'Rp 0';
  if(prev){
    if(remain<=0){prev.innerText='Belum ada saldo emas yang bisa dijual.';}
    else if(!price){prev.innerText='Harga emas belum tersedia. Refresh atau isi harga jual manual.';}
    else if(gram<=0){prev.innerText=`Sisa emas kamu ${formatGoldGram(remain)}. Hasil penjualan otomatis masuk Kas Utama (BUKAN Dana Darurat).`;}
    else if(gram>remain+0.00005){prev.innerText=`Berat jual (${formatGoldGram(gram)}) melebihi sisa emas (${formatGoldGram(remain)}).`;}
    else{
      const sisaSetelah=Math.max(0,roundGoldGram(remain-gram));
      const activeRealtimePrice=getActiveGoldPrice()||price;
      const nilaiSisa=Math.round(sisaSetelah*activeRealtimePrice);
      prev.innerText=`Jual ${formatGoldGram(gram)} -> Masuk Kas Utama ${formatRupiah(net)}. Sisa emas nanti ${formatGoldGram(sisaSetelah)} (nilai realtime ${formatRupiah(nilaiSisa)}).`;
    }
  }
}
function renderGoldSellModal(){
  const isRp=goldSellMode==='rupiah';
  if($('goldSellModeRupiah'))$('goldSellModeRupiah').classList.toggle('active',isRp);
  if($('goldSellModeGram'))$('goldSellModeGram').classList.toggle('active',!isRp);
  if($('goldSellMainLabel'))$('goldSellMainLabel').innerText=isRp?'Nominal hasil jual':'Berat emas dijual';
  const input=$('goldSellValue');
  if(input){
    input.placeholder=isRp?'500000':'0,5';
    input.step=isRp?'1000':'0.0001';
    input.inputMode=isRp?'numeric':'decimal';
  }
  renderGoldSellQuickPresets();
  updateGoldSellPreview();
}
function openGoldSellModal(){
  const summary=getGoldSummary();
  if(summary.remainingGram<=0){showToast('Belum ada sisa emas yang bisa dijual');return;}
  goldSellMode='gram';
  if($('goldSellDate'))$('goldSellDate').value=getLocalDateString();
  if($('goldSellValue'))$('goldSellValue').value='';
  if($('goldSellGram'))$('goldSellGram').value='';
  if($('goldSellGrossNominal'))$('goldSellGrossNominal').value='';
  if($('goldSellManualPrice'))$('goldSellManualPrice').value='';
  if($('goldSellAdminFee'))$('goldSellAdminFee').value='0';
  if($('goldSellNote'))$('goldSellNote').value='';
  renderGoldSellModal();
  $('goldSellModal').classList.remove('hidden');
  setTimeout(()=>{if($('goldSellValue'))$('goldSellValue').focus();},80);
}
function closeGoldSellModal(){const m=$('goldSellModal');if(m)m.classList.add('hidden');}
async function saveGoldSell(){
  handleGoldSellValueInput();
  if(!goldTableReady){await loadGoldPurchases().catch(()=>{});}
  if(!goldTableReady){showToast('Tabel gold_purchases belum ada di Supabase. Jalankan file SQL dulu.',6000);return;}
  const summary=getGoldSummary();
  const remain=Number(summary.remainingGram||0);
  if(remain<=0){showToast('Sisa emas 0 gr');return;}
  const price=getActiveGoldSellPrice();
  if(!price||price<=0){showToast('Harga jual emas belum tersedia');return;}
  let gram=roundGoldGram($('goldSellGram')?.value||0);
  if(gram>remain&&gram<=remain+0.00005)gram=remain;
  if(gram<=0){showToast('Isi berat atau nominal emas yang dijual');return;}
  if(gram>remain){showToast(`Berat jual melebihi sisa emas (${formatGoldGram(remain)})`);return;}
  const gross=Math.round(Number($('goldSellGrossNominal')?.value||0)||Math.round(gram*price));
  const fee=Math.max(0,Math.round(Number($('goldSellAdminFee')?.value||0)||0));
  const netReceive=Math.max(0,gross-fee);
  if(netReceive<=0){showToast('Nominal masuk Kas Utama harus lebih dari 0');return;}
  const sellDate=String($('goldSellDate')?.value||getLocalDateString()).slice(0,10);
  const note=String($('goldSellNote')?.value||'').trim();
  const sisaSetelah=Math.max(0,roundGoldGram(remain-gram));
  if(!confirm(`Jual Tabungan Emas?\n\nBerat dijual: ${formatGoldGram(gram)}\nMasuk Kas Utama: ${formatRupiah(netReceive)}\n(TIDAK kembali ke Dana Darurat)\nSisa emas nanti: ${formatGoldGram(sisaSetelah)}`))return;
  const goldId=Date.now()+90;
  const txId=goldId+1;
  let goldInserted=false;
  try{
    const descGold=`Jual emas ${formatGoldGram(gram)}${note?' - '+note:''}`;
    await insertGoldPurchaseEntry({
      id:goldId,
      date:sellDate,
      entry_type:'sell',
      funding_source:'main',
      gram,
      price_per_gram:price,
      gold_amount:gross,
      admin_fee:fee,
      total_payment:netReceive,
      description:descGold,
      linked_tx_id:txId,
      linked_emergency_id:null
    });
    goldInserted=true;
    const txDesc=`${GOLD_SELL_PREFIX}${gram.toFixed(4)}GR@${price}|NET:${netReceive}|GP:${goldId}] ${descGold} -> Masuk Kas Utama`;
    await saveTransaction({id:txId,date:sellDate,description:txDesc,amount:netReceive,type:'income'});
    await Promise.all([loadTransactions(),loadGoldPurchases()]);
    render();renderCashFisik();renderGoldSection();
    closeGoldSellModal();
    showToast(`Emas terjual ${formatGoldGram(gram)} -> +${formatRupiah(netReceive)} masuk Kas Utama`);
  }catch(e){
    if(goldInserted){try{await deleteGoldPurchaseEntryById(goldId);}catch(_){}}
    showToast('Gagal simpan jual emas: '+(e.message||e),6000);
  }
}
function openGoldHistoryModal(){
  renderGoldHistoryModal();
  $('goldHistoryModal')?.classList.remove('hidden');
}
function closeGoldHistoryModal(){
  $('goldHistoryModal')?.classList.add('hidden');
}
function renderGoldHistoryModal(){
  const summary=getGoldSummary();
  const activePrice=getActiveGoldPrice();
  const realtimeVal=activePrice>0?roundRp(summary.remainingGram*activePrice):0;
  if($('goldHistRemainGram'))$('goldHistRemainGram').innerText=formatGoldGram(summary.remainingGram);
  if($('goldHistRealtimeVal'))$('goldHistRealtimeVal').innerText=formatRupiah(realtimeVal);
  if($('goldHistBoughtGram'))$('goldHistBoughtGram').innerText=formatGoldGram(summary.totalBoughtGram);
  if($('goldHistSoldGram'))$('goldHistSoldGram').innerText=formatGoldGram(summary.totalSoldGram);
  const box=$('goldHistoryList');if(!box)return;
  if(!goldTableReady){
    box.innerHTML='<div class="empty">Tabel <code>gold_purchases</code> belum dibuat di Supabase. Jalankan file SQL dulu.</div>';
    return;
  }
  const rows=summary.rows||[];
  if(!rows.length){
    box.innerHTML='<div class="empty">Belum ada riwayat beli atau jual emas</div>';
    return;
  }
  box.innerHTML=rows.map(r=>{
    const isSell=r.entry_type==='sell';
    const isEf=!isSell&&r.funding_source==='emergency_fund';
    const badge=isSell
      ?'<span class="gold-sell-badge">Jual -> Kas Utama</span>'
      :(isEf?'<span class="ef-source-badge">Dana Darurat</span>':'<span class="gold-source-badge">Kas Utama</span>');
    const title=isSell?`Jual ${formatGoldGram(r.gram)}`:`Beli ${formatGoldGram(r.gram)}`;
    const sign=isSell?'+':'';
    const color=isSell?'#15803d':'#805300';
    return `<div class="item">
      <div class="left">
        <div class="icon ${isSell?'in':'out'}">${isSell?'+':'G'}</div>
        <div class="desc">
          <b>${escapeHtml(title)}${badge}</b>
          <small>${escapeHtml(r.date)} · ${formatRupiah(r.price_per_gram)}/gr${r.description?' · '+escapeHtml(r.description):''}</small>
        </div>
      </div>
      <div class="right history-action-stack">
        <b class="num" style="color:${color}">${sign}${formatRupiah(r.total_payment)}</b>
        <button class="x history-delete-btn" type="button" onclick="deleteGoldPurchaseWithPin(${Number(r.id)})" title="Hapus riwayat emas">×</button>
      </div>
    </div>`;
  }).join('');
}
function deleteGoldPurchaseWithPin(id){
  const r=(goldPurchases||[]).find(x=>Number(x.id)===Number(id));
  if(!r)return;
  if(r.entry_type!=='sell'){
    const s=getGoldSummary();
    if(roundGoldGram(s.totalBoughtGram-r.gram)+0.00005<s.totalSoldGram){
      showToast('Tidak bisa hapus beli emas ini karena sebagian gram sudah tercatat terjual. Hapus transaksi Jual Emas dulu.',5500);
      return;
    }
  }
  openPasswordModal(async()=>{
    const extraMsg=r.funding_source==='emergency_fund'
      ?'Dana Darurat yang dipakai untuk beli emas ini akan dikembalikan.'
      :(r.entry_type==='sell'?'Pemasukan hasil jual di Kas Utama ikut dihapus.':'Transaksi kas utama terkait juga dihapus jika masih ada.');
    if(!confirm(`Hapus catatan ${r.entry_type==='sell'?'Jual':'Beli'} Emas ${formatGoldGram(r.gram)}?\n${extraMsg}`))return;
    try{
      if(r.linked_emergency_id){
        await deleteEmergencyFundEntryById(r.linked_emergency_id).catch(()=>{});
      }
      if(r.linked_tx_id){
        const linkedTx=(transactions||[]).find(t=>Number(t.id)===Number(r.linked_tx_id));
        if(linkedTx)await deleteTransactionFromDB(linkedTx.id).catch(()=>{});
      }
      await deleteGoldPurchaseEntryById(r.id);
      await Promise.all([loadTransactions(),loadGoldPurchases(),loadEmergencyFundHistory()]);
      render();renderCashFisik();renderGoldSection();renderGoldHistoryModal();
      showToast('Riwayat emas dihapus');
    }catch(e){showToast('Gagal hapus emas: '+(e.message||e));}
  });
}

const ZAKAT_LOCAL_BACKUP_KEY='kas_zakat_history_backup_v2';
function roundRp(n){const x=Number(n||0);return Number.isFinite(x)?Math.round(x):0}
function normalizeZakatRecord(r={}){
  const zakatPaidRaw=r.zakatPaid??r.zakat_paid??0;
  const rawProfit=roundRp(r.profitAtPayment??r.profit_at_payment??0);
  const paid=roundRp(zakatPaidRaw);
  const profitFromPaid=paid?roundRp(paid/0.025):0;
  // Fix data lama: kalau profitAtPayment pernah tersimpan sebesar nominal zakat,
  // basis laba yang sudah dizakatkan dipulihkan dari zakatPaid / 2.5%.
  let profit=Math.max(rawProfit,profitFromPaid);
  if(!profit&&rawProfit)profit=rawProfit;
  const note=r.note||'';
  const autoCancelled=!!r.cancelled&&/auto batal/i.test(note);
  const migrated=paid&&rawProfit&&profitFromPaid>rawProfit;
  const finalNote=autoCancelled?(note+' · dipulihkan oleh fix'):(migrated&&!/basis zakat dipulihkan/i.test(note)?(note+' · basis zakat dipulihkan'):note);
  return {id:Number(r.id)||Date.now(),date:r.date||getWibDateTimeString(),profitAtPayment:profit,zakatPaid:paid||roundRp(profit*0.025),cancelled:autoCancelled?false:!!r.cancelled,cancelledAt:autoCancelled?null:(r.cancelledAt||r.cancelled_at||null),note:finalNote};
}
function getZakatHistory(){return Array.isArray(zakatHistory)?zakatHistory:[]}
function persistZakatLocal(history=getZakatHistory()){try{localStorage.setItem(ZAKAT_LOCAL_BACKUP_KEY,JSON.stringify((history||[]).map(normalizeZakatRecord)))}catch(e){}}
function readZakatLocal(){try{return (JSON.parse(localStorage.getItem(ZAKAT_LOCAL_BACKUP_KEY)||'[]')||[]).map(normalizeZakatRecord)}catch(e){return[]}}
async function loadZakatHistory(){
  await ensureKasArchiveLoaded(false).catch(()=>{});
  const archivedZakat=(kasArchiveBundleCache?.tables?.zakat_history||[]).map(r=>normalizeZakatRecord({...r,_fromSamsungArchive:true}));
  if(!supabaseClient){
    const localRows=readZakatLocal();
    zakatHistory=window.SamsungArchive
      ? window.SamsungArchive.mergeRows(archivedZakat,localRows,'id',{markArchivedOnly:true})
      : localRows;
    return zakatHistory;
  }
  const{data,error}=await supabaseClient.from('zakat_history').select('*').eq('owner_id',OWNER_ID).order('id',{ascending:true});
  if(error){
    const backup=readZakatLocal();
    const baseRows=backup.length?backup:[];
    zakatHistory=window.SamsungArchive
      ? window.SamsungArchive.mergeRows(archivedZakat,baseRows,'id',{markArchivedOnly:true})
      : baseRows;
    if(zakatHistory.length){showToast('Riwayat zakat pakai backup lokal/arsip');return zakatHistory;}
    throw error;
  }
  const liveRows=(data||[]).map(normalizeZakatRecord);
  zakatHistory=window.SamsungArchive
    ? window.SamsungArchive.mergeRows(archivedZakat,liveRows,'id',{markArchivedOnly:true})
    : liveRows;
  persistZakatLocal(zakatHistory);
  return zakatHistory;
}
async function saveZakatHistory(history){
  const clean=(history||[]).map(r=>({...normalizeZakatRecord(r),_fromSamsungArchive:Boolean(r?._fromSamsungArchive)}));
  const old=getZakatHistory();
  zakatHistory=clean;
  persistZakatLocal(clean);
  if(!supabaseClient)return;
  const del=await supabaseClient.from('zakat_history').delete().eq('owner_id',OWNER_ID);
  if(del.error){zakatHistory=old;persistZakatLocal(old);throw del.error}
  const liveOnly=clean.filter(r=>!r._fromSamsungArchive);
  if(!liveOnly.length)return;
  const rows=liveOnly.map(r=>({id:r.id,owner_id:OWNER_ID,date:r.date,profit_at_payment:roundRp(r.profitAtPayment),zakat_paid:roundRp(r.zakatPaid),cancelled:!!r.cancelled,cancelled_at:r.cancelledAt||null,note:r.note||''}));
  const ins=await supabaseClient.from('zakat_history').insert(rows);
  if(ins.error){showToast('Zakat aman di backup lokal, Supabase gagal simpan');throw ins.error}
}
async function appendZakatHistoryRecord(record){
  const row=normalizeZakatRecord(record);
  zakatHistory=[...getZakatHistory(),row];
  persistZakatLocal(zakatHistory);
  if(!supabaseClient)return;
  const payload={id:row.id,owner_id:OWNER_ID,date:row.date,profit_at_payment:roundRp(row.profitAtPayment),zakat_paid:roundRp(row.zakatPaid),cancelled:false,cancelled_at:null,note:row.note||''};
  const ins=await supabaseClient.from('zakat_history').insert(payload);
  if(ins.error)throw ins.error;
}
async function appendZakatHistory(row){return appendZakatHistoryRecord(row)}
function getWibDateTimeString(){const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`}
function getJakartaDateTimeString(){return getWibDateTimeString()}
function getWibDateOffsetString(offsetDays=0){const today=getLocalDateString();const ms=new Date(`${today}T00:00:00+07:00`).getTime()+(Number(offsetDays||0)*86400000);return getLocalDateString(new Date(ms))}
function getZakatCutoffDate(){return getWibDateOffsetString(-1)}
function isOnOrBeforeZakatCutoff(date){const d=String(date||'').slice(0,10);return !!d&&d<=getZakatCutoffDate()}
function getZakatBasisLabel(){return `s.d ${getZakatCutoffDate()} (H-1 / data final)`}
function getTotalProfit(){
  // Basis zakat dibuat FINAL sampai H-1 agar tidak berubah saat ada transaksi baru hari ini.
  // Yang dihitung hanya pemasukan manual + SERVER LOCK sampai kemarin (pelunasan piutang & jual emas tidak dihitung omset laba baru).
  let totalIncome=0;
  (transactions||[]).forEach(t=>{
    if(t&&t.type==='income'&&!isPiutangPaymentTx(t)&&!isGoldSellTx(t)&&!isSaldoAwalTx(t)&&isOnOrBeforeZakatCutoff(t.date))totalIncome+=Number(t.amount||0);
  });
  return computeEstimatedGrossProfit(totalIncome,d=>isOnOrBeforeZakatCutoff(d)).totalProfit;
}
function getZakatCoveredProfit(r={}){const profit=roundRp(r.profitAtPayment??r.profit_at_payment??0),paid=roundRp(r.zakatPaid??r.zakat_paid??0),fromPaid=paid?roundRp(paid/0.025):0;return Math.max(profit,fromPaid)}
function getPaidProfitFromZakatRow(r){return (!r||r.cancelled)?0:getZakatCoveredProfit(r)}
function getTotalProfitZakatPaid(){return getZakatHistory().reduce((a,r)=>a+(!r.cancelled?getZakatCoveredProfit(r):0),0)}
function getUnpaidProfit(){return Math.max(0,roundRp(getTotalProfit()-getTotalProfitZakatPaid()))}
function getCurrentZakatDue(){return roundRp(getUnpaidProfit()*.025)}

async function getZakatExpenseCategory(){
  // Bayar zakat harus masuk sebagai pengeluaran agar Saldo Bersih ikut berkurang.
  // Kalau tabel kategori sedang bermasalah, transaksi tetap disimpan dengan category_name='Zakat'.
  try{
    await loadExpenseCategories();
    let cat=getCategoryByName(ZAKAT_CATEGORY_NAME);
    if(!cat){
      try{await insertExpenseCategory(ZAKAT_CATEGORY_NAME,3);}catch(e){console.warn('Auto kategori Zakat gagal:',e)}
      await loadExpenseCategories();
      cat=getCategoryByName(ZAKAT_CATEGORY_NAME);
    }
    return cat||{id:null,name:ZAKAT_CATEGORY_NAME};
  }catch(e){
    console.warn('Kategori Zakat tidak siap, pakai category_name saja:',e);
    return {id:null,name:ZAKAT_CATEGORY_NAME};
  }
}
function validateAndCancelInvalidZakat(){
  // Jangan auto-batalkan riwayat zakat yang sudah dibayar.
  // Riwayat lama yang sempat auto-batal dipulihkan lewat normalizeZakatRecord().
  return false;
}
function parseRupiahDigitsInput(raw){
  const str=String(raw??'').trim();
  if(!str||str.includes('-'))return 0;
  const digits=str.replace(/[^0-9]/g,'');
  return digits?roundRp(Number(digits)):0;
}
async function markZakatPaid(){
  const due=getCurrentZakatDue();
  if(due<=0){showToast('Zakat sudah lunas');return}
  const unpaid=getUnpaidProfit();
  const ds=getWibDateTimeString();
  const cutoff=getZakatCutoffDate();
  const rawInput=prompt(
    `Bayar Zakat Mal (bisa cicil)\nData final sampai ${cutoff} (H-1)\nKewajiban saat ini: ${formatRupiah(due)}\n(2.5% × ${formatRupiah(unpaid)})\n\nMasukkan nominal yang dibayar hari ini (Rupiah penuh):`,
    String(due)
  );
  if(rawInput===null)return;
  const payAmount=parseRupiahDigitsInput(rawInput);
  if(payAmount<=0){showToast('Nominal bayar zakat tidak valid');return}
  if(payAmount>due){showToast(`Maksimal bayar lewat kartu Zakat Mal: ${formatRupiah(due)}`,4500);return}
  const isFull=payAmount>=due;
  const coveredProfit=isFull?unpaid:Math.min(unpaid,roundRp(payAmount/0.025));
  const sisa=Math.max(0,roundRp(due-payAmount));
  const modeLabel=isFull?'Bayar Lunas':'Cicil';
  if(confirm(`${modeLabel} Zakat Mal:
Data final sampai ${cutoff} (H-1)
Dibayar sekarang: ${formatRupiah(payAmount)}
Sisa kewajiban Zakat Mal: ${formatRupiah(sisa)}

Nominal ini akan otomatis masuk Pengeluaran kategori Zakat, jadi Saldo Bersih & sisa Zakat Mal ikut berkurang tanpa double.
Transaksi hari ini tidak ikut. Lanjutkan?`)){
    const baseId=Date.now();
    const txId=baseId;
    let txSaved=false;
    try{
      const cat=await getZakatExpenseCategory();
      const txPayload={
        id:txId,
        date:getLocalDateString(),
        description:isFull?`Zakat Mal [ZAKAT:${cutoff}]`:`Cicil Zakat Mal [ZAKAT:${cutoff}]`,
        amount:payAmount,
        type:'expense',
        category_id:cat&&cat.id?Number(cat.id):null,
        category_name:ZAKAT_CATEGORY_NAME
      };
      await saveTransaction(txPayload);
      txSaved=true;
      await appendZakatHistoryRecord({
        id:baseId+1,
        date:ds,
        profitAtPayment:coveredProfit,
        zakatPaid:payAmount,
        cancelled:false,
        note:`${isFull?'Zakat 2.5%':'Cicil Zakat 2.5%'} dari laba ${formatRupiah(coveredProfit)} sampai ${cutoff} · otomatis masuk pengeluaran Zakat · tx:${txId}`
      });
      await loadTransactions();
      renderCategorySelects();
      render();
      showToast(isFull
        ?`Zakat lunas ${formatRupiah(payAmount)}. Saldo Bersih otomatis berkurang.`
        :`Cicil Zakat ${formatRupiah(payAmount)} tersimpan. Sisa Zakat Mal: ${formatRupiah(sisa)}`,
        4500
      );
    }catch(e){
      if(txSaved){
        try{await deleteTransactionFromDB(txId);await loadTransactions();render();}catch(rollbackErr){console.warn('Rollback transaksi zakat gagal:',rollbackErr)}
      }
      showToast('Gagal bayar zakat: '+(e.message||e));
    }
  }
}
function showZakatHistoryModal(){const h=getZakatHistory(),box=$('zakatHistoryList');box.innerHTML=h.length?h.slice().reverse().map(r=>`<div class="item ${r.cancelled?'danger-card':''}"><div class="desc"><b>${r.date} ${r.cancelled?'(Batal)':''}</b><small>Dari laba ${formatRupiah(r.profitAtPayment)}</small></div><b class="num ${r.cancelled?'red':'gold'}">${formatRupiah(r.zakatPaid)}</b></div>`).join(''):'<div class="empty">Belum ada riwayat zakat</div>';$('zakatHistoryModal').classList.remove('hidden')}
function closeZakatHistoryModal(){$('zakatHistoryModal').classList.add('hidden')}

// =====================================================
// DANA DARURAT (TABEL TERPISAH & AMAN DARI FULL RESET)
// 5% dari Cash Fisik yang sudah final sampai H-1.
// Tersimpan permanen di public.emergency_fund_entries (masuk & terpakai).
// Saat dipakai belanja / beli emas dari Dana Darurat, kas & laba tidak ikut terpotong.
// =====================================================
const EMERGENCY_LOCAL_BACKUP_KEY='kas_dana_darurat_history_v1';
function getEmergencyMonthKey(date=getLocalDateString()){return String(date||getLocalDateString()).slice(0,7)}
function getEmergencyCutoffDate(){return getWibDateOffsetString(-1)}
function isEmergencyFundTx(t={}){
  const desc=String(t&&t.description||'');
  const cat=String(t&&t.category_name||'');
  if(isEmergencyFundedTx(t))return false;
  return desc.includes(EMERGENCY_PREFIX)||cat.toLowerCase()===EMERGENCY_CATEGORY_NAME.toLowerCase();
}
function isAutoEmergencyFundTx(t={}){
  const desc=String(t&&t.description||'');
  return !!(t&&t.type==='expense'&&!isEmergencyFundedTx(t)&&desc.includes(EMERGENCY_PREFIX));
}
function getEmergencyFundHistory(){return Array.isArray(emergencyFundHistory)?emergencyFundHistory:[]}
function normalizeEmergencyFundRecord(r={}){
  const rawAmt=Number(r.amount??r.amountSaved??r.amount_saved??0)||0;
  const kind=String(r.kind||'in').toLowerCase()==='out'?'out':'in';
  const date=String(r.date||getLocalDateString()).slice(0,10);
  const monthKey=String(r.month_key||r.monthKey||date.slice(0,7)||getEmergencyMonthKey()).slice(0,7);
  return {
    id:Number(r.id)||Date.now(),
    owner_id:r.owner_id||OWNER_ID,
    date,
    kind,
    amount:roundRp(Math.abs(rawAmt)),
    month_key:monthKey,
    cutoff_date:String(r.cutoff_date||r.cutoffDate||'').slice(0,10),
    is_auto_target:Boolean(r.is_auto_target??r.isAutoTarget??false),
    target_type:String(r.target_type||r.targetType||(kind==='out'?'expense':'target_5pct')),
    description:String(r.description||r.note||''),
    linked_tx_id:Number(r.linked_tx_id??r.linkedTxId??r.transactionId??r.transaction_id??0)||null,
    linked_gold_id:Number(r.linked_gold_id??r.linkedGoldId??0)||null,
    created_at:r.created_at||new Date().toISOString()
  };
}
function persistEmergencyFundLocal(history=getEmergencyFundHistory()){
  try{localStorage.setItem(EMERGENCY_LOCAL_BACKUP_KEY,JSON.stringify((history||[]).map(normalizeEmergencyFundRecord)))}catch(e){}
}
function readEmergencyFundLocal(){
  try{return (JSON.parse(localStorage.getItem(EMERGENCY_LOCAL_BACKUP_KEY)||'[]')||[]).map(normalizeEmergencyFundRecord)}catch(e){return[]}
}

function parseEmergencyMonthFromTransaction(t={}){
  const desc=String(t&&t.description||'');
  const m=desc.match(/\[DANA_DARURAT:(\d{4}-\d{2})/i);
  return (m&&m[1]) || String(t&&t.date||getLocalDateString()).slice(0,7) || getEmergencyMonthKey();
}
function parseEmergencyCutoffFromTransaction(t={}){
  const desc=String(t&&t.description||'');
  const m=desc.match(/sampai\s+(\d{4}-\d{2}-\d{2})/i);
  return (m&&m[1]) || String(t&&t.date||getLocalDateString()).slice(0,10) || getEmergencyCutoffDate();
}
async function syncEmergencyFundHistoryFromTransactions(){
  await migrateLegacyEmergencyAndGoldFromTransactions();
}
async function loadEmergencyFundHistory(){
  if(!supabaseClient){emergencyFundHistory=readEmergencyFundLocal();emergencyFundTableReady=false;return emergencyFundHistory}
  const {data,error}=await supabaseClient
    .from(EMERGENCY_FUND_TABLE)
    .select('*')
    .eq('owner_id',OWNER_ID)
    .order('date',{ascending:false})
    .order('id',{ascending:false});
  if(error){
    if(isMissingTableError(error)){
      emergencyFundTableReady=false;
      emergencyFundHistory=[];
      return emergencyFundHistory;
    }
    const backup=readEmergencyFundLocal();
    if(backup.length){emergencyFundHistory=backup;return emergencyFundHistory;}
    throw error;
  }
  emergencyFundTableReady=true;
  emergencyFundHistory=(data||[]).map(normalizeEmergencyFundRecord);
  persistEmergencyFundLocal(emergencyFundHistory);
  return emergencyFundHistory;
}
async function insertEmergencyFundEntry(entry){
  const norm=normalizeEmergencyFundRecord(entry);
  const payload={
    id:norm.id,
    owner_id:OWNER_ID,
    date:norm.date,
    kind:norm.kind,
    amount:norm.amount,
    month_key:norm.month_key,
    cutoff_date:norm.cutoff_date,
    is_auto_target:norm.is_auto_target,
    target_type:norm.target_type,
    description:norm.description,
    linked_tx_id:norm.linked_tx_id,
    linked_gold_id:norm.linked_gold_id
  };
  const {error}=await supabaseClient.from(EMERGENCY_FUND_TABLE).insert(payload);
  if(error)throw error;
  emergencyFundHistory=[norm,...(emergencyFundHistory||[]).filter(x=>Number(x.id)!==Number(norm.id))];
  persistEmergencyFundLocal(emergencyFundHistory);
  return norm;
}
async function deleteEmergencyFundEntryById(id){
  const {error}=await supabaseClient.from(EMERGENCY_FUND_TABLE).delete().eq('owner_id',OWNER_ID).eq('id',Number(id));
  if(error)throw error;
  emergencyFundHistory=(emergencyFundHistory||[]).filter(x=>Number(x.id)!==Number(id));
  persistEmergencyFundLocal(emergencyFundHistory);
}
async function saveEmergencyFundHistory(history){
  if(!supabaseClient||!emergencyFundTableReady)return;
  const rows=(history||[]).map(normalizeEmergencyFundRecord);
  for(const row of rows){
    const exists=(emergencyFundHistory||[]).some(x=>Number(x.id)===Number(row.id));
    if(!exists&&row.amount>0){
      try{await insertEmergencyFundEntry(row);}catch(e){console.warn('Restore emergency entry info:',e);}
    }
  }
}

// ============================================================
// SALDO AWAL (BULAN LALU) — TABEL KHUSUS SUPABASE (opening_balances)
// Dilindungi dari Hapus Semua Data Full & Reset Manual.
// ============================================================
function getOpeningBalances(){return Array.isArray(openingBalances)?openingBalances:[]}
function normalizeOpeningBalanceRecord(r={}){
  const date=String(r.date||getLocalDateString()).slice(0,10);
  const monthKey=String(r.month_key||r.monthKey||date.slice(0,7)||getLocalDateString().slice(0,7)).slice(0,7);
  return {
    id:Number(r.id)||Date.now(),
    owner_id:r.owner_id||OWNER_ID,
    date,
    month_key:monthKey,
    amount:roundRp(Math.abs(Number(r.amount||0))),
    description:String(r.description||r.note||SALDO_AWAL_CATEGORY_NAME).trim()||SALDO_AWAL_CATEGORY_NAME,
    created_at:r.created_at||new Date().toISOString()
  };
}
function persistOpeningBalancesLocal(list=getOpeningBalances()){
  try{localStorage.setItem(OPENING_BALANCE_LOCAL_BACKUP_KEY,JSON.stringify((list||[]).map(normalizeOpeningBalanceRecord)))}catch(e){}
}
function readOpeningBalancesLocal(){
  try{return (JSON.parse(localStorage.getItem(OPENING_BALANCE_LOCAL_BACKUP_KEY)||'[]')||[]).map(normalizeOpeningBalanceRecord)}catch(e){return[]}
}
function getOpeningBalanceTotal(datePred=null,opts={}){
  const respectArchive=Boolean(opts&&opts.respectArchiveDedupe);
  return getOpeningBalances()
    .filter(r=>{
      if(!r)return false;
      if(datePred&&!datePred(String(r.date||'').slice(0,10)))return false;
      if(respectArchive&&window.SamsungArchive&&kasArchivedTxMonthsSet.size>0){
        if(window.SamsungArchive.isOpeningBalanceSupersededByArchive(r,kasArchivedTxMonthsSet))return false;
      }
      return true;
    })
    .reduce((sum,r)=>sum+Math.max(0,roundRp(r.amount||0)),0);
}
async function loadOpeningBalances(){
  if(!supabaseClient){openingBalances=readOpeningBalancesLocal();openingBalanceTableReady=false;return openingBalances}
  const {data,error}=await supabaseClient
    .from(OPENING_BALANCE_TABLE)
    .select('*')
    .eq('owner_id',OWNER_ID)
    .order('date',{ascending:false})
    .order('id',{ascending:false});
  if(error){
    if(isMissingTableError(error)){
      openingBalanceTableReady=false;
      openingBalances=[];
      return openingBalances;
    }
    const backup=readOpeningBalancesLocal();
    if(backup.length){openingBalances=backup;return openingBalances;}
    throw error;
  }
  openingBalanceTableReady=true;
  openingBalances=(data||[]).map(normalizeOpeningBalanceRecord);
  persistOpeningBalancesLocal(openingBalances);
  return openingBalances;
}
async function insertOpeningBalanceEntry(entry){
  const norm=normalizeOpeningBalanceRecord(entry);
  const payload={
    id:norm.id,
    owner_id:OWNER_ID,
    date:norm.date,
    month_key:norm.month_key,
    amount:norm.amount,
    description:norm.description
  };
  const {error}=await supabaseClient.from(OPENING_BALANCE_TABLE).insert(payload);
  if(error)throw error;
  openingBalances=[norm,...(openingBalances||[]).filter(x=>Number(x.id)!==Number(norm.id))];
  persistOpeningBalancesLocal(openingBalances);
  return norm;
}
async function deleteOpeningBalanceEntryById(id){
  const {error}=await supabaseClient.from(OPENING_BALANCE_TABLE).delete().eq('owner_id',OWNER_ID).eq('id',Number(id));
  if(error)throw error;
  openingBalances=(openingBalances||[]).filter(x=>Number(x.id)!==Number(id));
  persistOpeningBalancesLocal(openingBalances);
}
async function migrateLegacySaldoAwalFromTransactions(){
  if(!supabaseClient||!openingBalanceTableReady)return;
  const legacy=(transactions||[]).filter(isSaldoAwalTx);
  if(!legacy.length)return;
  for(const t of legacy){
    const amt=roundRp(t.amount||0);
    if(amt<=0)continue;
    const exists=(openingBalances||[]).some(x=>Number(x.id)===Number(t.id)||(x.date===t.date&&roundRp(x.amount)===amt&&cleanSaldoAwalDesc(x.description)===cleanSaldoAwalDesc(t.description)));
    if(!exists){
      try{
        await insertOpeningBalanceEntry({
          id:Number(t.id)||Date.now(),
          date:t.date||getLocalDateString(),
          amount:amt,
          description:cleanSaldoAwalDesc(t.description)
        });
      }catch(e){console.warn('Migrasi saldo awal info:',e);}
    }
    try{await deleteTransactionFromDB(Number(t.id));}catch(e){}
  }
  await loadTransactions().catch(()=>{});
}
function handleOpeningBalanceAmountPreview(inp){
  const v=getActualAmount(inp?.value||'');
  const el=$('obAmountPreview');
  if(el)el.innerText=v>0?formatRupiah(v):'';
}
function renderOpeningBalanceModal(){
  const list=getOpeningBalances().slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||(Number(b.id||0)-Number(a.id||0)));
  const total=getOpeningBalanceTotal(null);
  if($('openingBalanceModalTotal'))$('openingBalanceModalTotal').innerText=formatRupiah(total);
  if($('openingBalanceHistoryCount'))$('openingBalanceHistoryCount').innerText=`${list.length} data`;
  const badge=$('openingBalanceTableBadge');
  if(badge){
    badge.innerText=openingBalanceTableReady?'Aktif':'Perlu SQL';
    badge.style.background=openingBalanceTableReady?'#dcfce7':'#fee2e2';
    badge.style.color=openingBalanceTableReady?'#15803d':'#b91c1c';
  }
  const box=$('openingBalanceHistoryList');
  if(!box)return;
  if(!openingBalanceTableReady){
    box.innerHTML='<div class="empty" style="color:#b91c1c">Tabel <b>opening_balances</b> belum dibuat di Supabase.<br>Jalankan file SQL <code>supabase_opening_balances.sql</code> di Supabase SQL Editor dulu.</div>';
    return;
  }
  if(!list.length){
    box.innerHTML='<div class="empty">Belum ada Saldo Awal bulan lalu.</div>';
    return;
  }
  box.innerHTML=list.map(r=>{
    const superseded=window.SamsungArchive&&window.SamsungArchive.isOpeningBalanceSupersededByArchive(r,kasArchivedTxMonthsSet);
    return `
    <div class="debt-list-item">
      <div style="min-width:0;flex:1">
        <b style="font-size:13px;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(cleanSaldoAwalDesc(r.description))}</b>
        <small style="color:${superseded?'#15803d':'#0369a1'};font-weight:700">${escapeHtml(r.date)} · ${superseded?'Tercover Arsip Samsung (anti double-count)':'Kebal Reset'}</small>
      </div>
      <b class="num" style="font-size:13px;color:#0284c7;white-space:nowrap">+${formatRupiah(r.amount).replace('Rp','')}</b>
      <button class="x" onclick="deleteOpeningBalanceWithPin(${Number(r.id)})" title="Hapus saldo awal">×</button>
    </div>
  `;}).join('');
}
function openOpeningBalanceModal(){
  if($('obInputDate'))$('obInputDate').value=getLocalDateString();
  if($('obInputAmount'))$('obInputAmount').value='';
  if($('obInputDesc'))$('obInputDesc').value='';
  if($('obAmountPreview'))$('obAmountPreview').innerText='';
  renderOpeningBalanceModal();
  $('openingBalanceModal').classList.remove('hidden');
  setTimeout(()=>{try{$('obInputAmount')?.focus();}catch(e){}},80);
}
function closeOpeningBalanceModal(){
  $('openingBalanceModal')?.classList.add('hidden');
}
async function saveOpeningBalanceFromModal(){
  const date=String($('obInputDate')?.value||getLocalDateString()).slice(0,10);
  const amount=getActualAmount($('obInputAmount')?.value||'');
  const desc=String($('obInputDesc')?.value||'').trim()||SALDO_AWAL_CATEGORY_NAME;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return showToast('Tanggal tidak valid');
  if(!amount||amount<=0)return showToast('Nominal tidak valid');
  if(!openingBalanceTableReady){await loadOpeningBalances().catch(()=>{});}
  if(!openingBalanceTableReady){
    renderOpeningBalanceModal();
    return showToast('Tabel opening_balances belum ada di Supabase. Jalankan file SQL supabase_opening_balances.sql dulu.',6500);
  }
  const btn=$('saveOpeningBalanceBtn');
  const oldTxt=btn?btn.innerText:'';
  if(btn){btn.disabled=true;btn.innerText='Menyimpan...';}
  try{
    await insertOpeningBalanceEntry({id:Date.now(),date,amount,description:desc});
    if($('obInputAmount'))$('obInputAmount').value='';
    if($('obInputDesc'))$('obInputDesc').value='';
    if($('obAmountPreview'))$('obAmountPreview').innerText='';
    renderOpeningBalanceModal();
    render();
    showToast(`Saldo Awal ${formatRupiah(amount)} tersimpan di opening_balances (Kebal Reset Bulanan).`);
  }catch(e){
    showToast('Gagal simpan Saldo Awal: '+(e?.message||e),5000);
  }finally{
    if(btn){btn.disabled=false;btn.innerText=oldTxt||'Simpan Saldo Awal';}
  }
}
function deleteOpeningBalanceWithPin(id){
  closeOpeningBalanceModal();
  setTimeout(()=>{
    openPasswordModal(async()=>{
      try{
        await deleteOpeningBalanceEntryById(id);
        render();
        showToast('Saldo Awal dihapus');
      }catch(e){showToast('Gagal hapus: '+(e?.message||e));}
      setTimeout(()=>{openOpeningBalanceModal();},180);
    });
  },180);
}

let legacyMigrationBusy=false;
async function migrateLegacyEmergencyAndGoldFromTransactions(){
  if(!supabaseClient||legacyMigrationBusy)return;
  if(!emergencyFundTableReady&&!goldTableReady)return;
  legacyMigrationBusy=true;
  try{
    let changed=false;
    if(emergencyFundTableReady){
      const linkedTxIds=new Set((emergencyFundHistory||[]).map(r=>Number(r.linked_tx_id||0)).filter(Boolean));
      const existingIds=new Set((emergencyFundHistory||[]).map(r=>Number(r.id||0)).filter(Boolean));
      const legacyEf=(transactions||[]).filter(t=>{
        if(!t||!t.id)return false;
        if(isGoldPurchaseTx(t)||isEmergencyFundedTx(t))return false;
        if(!isEmergencyFundTx(t))return false;
        const refId=extractMetaTagId(t.description,'REF');
        if(refId&&existingIds.has(refId))return false;
        return !linkedTxIds.has(Number(t.id));
      });
      for(const t of legacyEf){
        const refId=extractMetaTagId(t.description,'REF');
        const newId=refId&&!existingIds.has(refId)?refId:(Number(t.id)+100000);
        const amt=roundRp(t.amount||0);
        if(amt<=0)continue;
        await insertEmergencyFundEntry({
          id:newId,
          date:String(t.date||getLocalDateString()).slice(0,10),
          kind:'in',
          amount:amt,
          month_key:parseEmergencyMonthFromTransaction(t),
          cutoff_date:parseEmergencyCutoffFromTransaction(t),
          is_auto_target:isAutoEmergencyFundTx(t),
          target_type:isAutoEmergencyFundTx(t)?'target_5pct':'topup',
          description:String(t.description||'').replace(/\[DANA_DARURAT:[^\]]+\]\s*/i,'').trim()||'Tabungan Dana Darurat',
          linked_tx_id:Number(t.id),
          linked_gold_id:null
        }).catch(()=>{});
        linkedTxIds.add(Number(t.id));
        existingIds.add(newId);
        changed=true;
      }
    }
    if(goldTableReady){
      const linkedTxIds=new Set((goldPurchases||[]).map(r=>Number(r.linked_tx_id||0)).filter(Boolean));
      const existingGoldIds=new Set((goldPurchases||[]).map(r=>Number(r.id||0)).filter(Boolean));
      const legacyGold=(transactions||[]).filter(t=>{
        if(!t||!t.id||!isGoldPurchaseTx(t))return false;
        const gpId=extractMetaTagId(t.description,'GP');
        if(gpId&&existingGoldIds.has(gpId))return false;
        return !linkedTxIds.has(Number(t.id));
      });
      for(const t of legacyGold){
        const gpId=extractMetaTagId(t.description,'GP');
        const newId=gpId&&!existingGoldIds.has(gpId)?gpId:(Number(t.id)+200000);
        const gram=getGoldGramFromTx(t);
        const goldAmt=getGoldPurchaseAmountFromTx(t);
        const admin=getGoldAdminFeeFromTx(t);
        const total=roundRp(t.amount||goldAmt+admin);
        const price=gram>0&&goldAmt>0?Math.round(goldAmt/gram):0;
        await insertGoldPurchaseEntry({
          id:newId,
          date:String(t.date||getLocalDateString()).slice(0,10),
          entry_type:'buy',
          funding_source:isEmergencyFundedTx(t)?'emergency_fund':'main',
          gram,
          price_per_gram:price,
          gold_amount:goldAmt,
          admin_fee:admin,
          total_payment:total,
          description:cleanGoldDesc(t.description),
          linked_tx_id:Number(t.id),
          linked_emergency_id:extractMetaTagId(t.description,'EF')
        }).catch(()=>{});
        linkedTxIds.add(Number(t.id));
        existingGoldIds.add(newId);
        changed=true;
      }
    }
    if(changed){
      await Promise.all([loadEmergencyFundHistory(),loadGoldPurchases()]).catch(()=>{});
    }
  }finally{legacyMigrationBusy=false;}
}

function getEmergencyCashFisikForDate(date){
  const day=String(date||'').slice(0,10);
  if(!day)return 0;
  const rows=transactions||[];
  const serverIncome=rows
    .filter(t=>t&&t.type==='income'&&isFirebaseUploaded(t)&&String(t.date||'').slice(0,10)===day)
    .reduce((sum,t)=>sum+Number(t.amount||0),0);
  const opsTotal=rows
    .filter(t=>t&&isOpsExpense(t)&&String(t.date||'').slice(0,10)===day)
    .reduce((sum,t)=>sum+Number(t.amount||0),0);
  const cashOutTotal=rows
    .filter(t=>t&&isCashOut(t)&&String(t.date||'').slice(0,10)===day)
    .reduce((sum,t)=>sum+Number(t.amount||0),0);
  const base=Math.max(0,roundRp(serverIncome-opsTotal-cashOutTotal));
  const adjustment=getCashDrawerAppliedAdjustmentForDate(day);
  return Math.max(0,roundRp(base+adjustment));
}
function getEmergencyCashFisikBasis(monthKey=getEmergencyMonthKey()){
  const cutoff=getEmergencyCutoffDate();
  const days=[...new Set((transactions||[])
    .map(t=>String(t&&t.date||'').slice(0,10))
    .filter(d=>d&&d.startsWith(monthKey)&&d<=cutoff))];
  return roundRp(days.reduce((sum,day)=>sum+getEmergencyCashFisikForDate(day),0));
}
function getEmergencyServerIncome(monthKey=getEmergencyMonthKey()){
  return getEmergencyCashFisikBasis(monthKey);
}
function getEmergencyFundTotals(){
  if(emergencyFundTableReady){
    const rows=(emergencyFundHistory||[]).map(normalizeEmergencyFundRecord);
    const totalIn=roundRp(rows.filter(r=>r.kind!=='out').reduce((s,r)=>s+Number(r.amount||0),0));
    const totalOut=roundRp(rows.filter(r=>r.kind==='out').reduce((s,r)=>s+Number(r.amount||0),0));
    const balance=roundRp(totalIn-totalOut);
    return {rows,totalIn,totalOut,balance};
  }
  const rows=(transactions||[]).filter(t=>t&&t.type==='expense'&&isEmergencyFundTx(t));
  const totalIn=roundRp(rows.reduce((s,t)=>s+Number(t.amount||0),0));
  return {rows:[],totalIn,totalOut:0,balance:totalIn};
}
function getEmergencyFundTotalSavedAll(){
  return getEmergencyFundTotals().balance;
}
function getEmergencySavedAmountFromTransactions(monthKey){
  if(emergencyFundTableReady){
    return roundRp((emergencyFundHistory||[])
      .map(normalizeEmergencyFundRecord)
      .filter(r=>r.kind!=='out'&&r.is_auto_target&&r.month_key===monthKey)
      .reduce((sum,r)=>sum+Number(r.amount||0),0));
  }
  return roundRp((transactions||[]).filter(t=>isAutoEmergencyFundTx(t)&&parseEmergencyMonthFromTransaction(t)===monthKey).reduce((sum,t)=>sum+Number(t.amount||0),0));
}
function getEmergencySavedCoveredIncome(monthKey=getEmergencyMonthKey()){
  const amt=getEmergencySavedAmount(monthKey);
  return amt>0?roundRp(amt/EMERGENCY_RATE):0;
}
function getEmergencySavedAmount(monthKey=getEmergencyMonthKey()){
  return getEmergencySavedAmountFromTransactions(monthKey);
}
function getUnpaidEmergencyIncome(monthKey=getEmergencyMonthKey()){
  return Math.max(0,roundRp(getEmergencyServerIncome(monthKey)-getEmergencySavedCoveredIncome(monthKey)));
}
function getCurrentEmergencyFundDue(monthKey=getEmergencyMonthKey()){
  return roundRp(getUnpaidEmergencyIncome(monthKey)*EMERGENCY_RATE);
}
async function getEmergencyExpenseCategory(){
  await loadExpenseCategories().catch(()=>{});
  let cat=getCategoryByName(EMERGENCY_CATEGORY_NAME);
  if(!cat){
    await insertExpenseCategory(EMERGENCY_CATEGORY_NAME,4);
    await loadExpenseCategories();
    cat=getCategoryByName(EMERGENCY_CATEGORY_NAME);
  }
  return cat;
}
async function markEmergencyFundSaved(){
  if(!emergencyFundTableReady){await loadEmergencyFundHistory().catch(()=>{});}
  if(!emergencyFundTableReady){
    showToast('Tabel emergency_fund_entries belum ada di Supabase. Jalankan file SQL dulu.',6000);
    return;
  }
  const monthKey=getEmergencyMonthKey(),cutoff=getEmergencyCutoffDate();
  const due=getCurrentEmergencyFundDue(monthKey);
  if(due<=0){showToast(`Dana Darurat bulan ${monthKey} sudah aman / belum ada Cash Fisik final`);return;}
  const unpaidIncome=getUnpaidEmergencyIncome(monthKey);
  const rawInput=prompt(
    `Nabung Dana Darurat (bisa cicil)\nBulan: ${monthKey} · Cash Fisik s.d ${cutoff} (H-1)\nKewajiban 5% saat ini: ${formatRupiah(due)}\n(5% × ${formatRupiah(unpaidIncome)})\n\nMasukkan nominal yang disisihkan hari ini (Rupiah penuh):`,
    String(due)
  );
  if(rawInput===null)return;
  const saveAmount=parseRupiahDigitsInput(rawInput);
  if(saveAmount<=0){showToast('Nominal nabung Dana Darurat tidak valid');return;}
  if(saveAmount>due){showToast(`Maksimal lewat tombol Nabung: ${formatRupiah(due)}. Untuk tambahan ekstra gunakan Riwayat / Pakai → Tambah.`,5500);return;}
  const isFull=saveAmount>=due;
  const sisa=Math.max(0,roundRp(due-saveAmount));
  const modeLabel=isFull?'Nabung Lunas':'Cicil Nabung';
  if(!confirm(`${modeLabel} Dana Darurat:\nBulan: ${monthKey}\nDisisihkan sekarang: ${formatRupiah(saveAmount)}\nSisa target bulan ini: ${formatRupiah(sisa)}\n\nSaldo masuk ke Buku Dana Darurat (aman saat Hapus Data Full) dan tercatat sebagai pengeluaran dari Kas Utama tanpa double. Lanjutkan?`))return;
  const baseId=Date.now()+77;
  const emId=baseId;
  const txId=baseId+1;
  const today=getLocalDateString();
  let emInserted=false;
  try{
    const cat=await getEmergencyExpenseCategory();
    const note=isFull?`Nabung Dana Darurat 5% sampai ${cutoff}`:`Cicil Dana Darurat 5% sampai ${cutoff}`;
    await insertEmergencyFundEntry({
      id:emId,
      date:today,
      kind:'in',
      amount:saveAmount,
      month_key:monthKey,
      cutoff_date:cutoff,
      is_auto_target:true,
      target_type:'target_5pct',
      description:note,
      linked_tx_id:txId,
      linked_gold_id:null
    });
    emInserted=true;
    const tx={id:txId,date:today,description:`${EMERGENCY_PREFIX}${monthKey}|REF:${emId}] ${isFull?'Tabungan':'Cicil Tabungan'} Dana Darurat sampai ${cutoff}`,amount:saveAmount,type:'expense',category_id:cat?Number(cat.id):null,category_name:EMERGENCY_CATEGORY_NAME};
    await saveTransaction(tx);
    await Promise.all([loadTransactions(),loadEmergencyFundHistory()]);
    render();renderCashFisik();
    showToast(isFull
      ?`Dana Darurat +${formatRupiah(saveAmount)} tersimpan (target bulan ${monthKey} lunas)`
      :`Cicil Dana Darurat +${formatRupiah(saveAmount)} tersimpan. Sisa target bulan ini: ${formatRupiah(sisa)}`,
      4500
    );
  }catch(e){
    if(emInserted){try{await deleteEmergencyFundEntryById(emId);}catch(_){}}
    showToast('Gagal simpan Dana Darurat: '+(e.message||e),6000);
  }
}

function renderEmergencyFundSection(){
  const monthKey=getEmergencyMonthKey(),cutoff=getEmergencyCutoffDate();
  const income=getEmergencyServerIncome(monthKey),unpaid=getUnpaidEmergencyIncome(monthKey),due=getCurrentEmergencyFundDue(monthKey),saved=getEmergencySavedAmount(monthKey);
  const totals=getEmergencyFundTotals();
  if($('emergencyFundTotalSavedDisplay'))$('emergencyFundTotalSavedDisplay').innerText=formatRupiah(totals.balance);
  if($('emergencyFundTotalBreakdown')){
    $('emergencyFundTotalBreakdown').innerText=emergencyFundTableReady
      ? `Masuk ${formatRupiah(totals.totalIn)} · Terpakai ${formatRupiah(totals.totalOut)} · Tap untuk kelola`
      : 'Tabel emergency_fund_entries belum dibuat di Supabase — jalankan SQL';
  }
  if($('emergencyFundAmountLarge'))$('emergencyFundAmountLarge').innerText=formatRupiah(due);
  if($('emergencyFundIncomeDisplay'))$('emergencyFundIncomeDisplay').innerText=formatRupiah(income);
  if($('emergencyFundUnpaidDisplay'))$('emergencyFundUnpaidDisplay').innerText=formatRupiah(unpaid);
  if($('emergencyFundBasisInfo'))$('emergencyFundBasisInfo').innerText=`Dana Darurat = 5% × Cash Fisik bulan ${monthKey} sampai ${cutoff} (H-1). Sudah nabung 5% bulan ini: ${formatRupiah(saved)}. Saldo Dana Darurat tersimpan permanen: ${formatRupiah(totals.balance)}.`;
  const btn=$('payEmergencyFundBtn'),st=$('emergencyFundStatusText');
  if(btn&&income<=0){btn.disabled=true;btn.style.opacity=.55;if(st)st.innerText=`Belum ada Cash Fisik final bulan ${monthKey} sampai ${cutoff}`;}
  else if(btn&&due<=0){btn.disabled=true;btn.style.opacity=.55;if(st)st.innerText=`Dana Darurat bulan ${monthKey} sudah aman ✓`;}
  else if(btn){btn.disabled=false;btn.style.opacity=1;if(st)st.innerText=`Wajib nabung 5% bulan ${monthKey}: ${formatRupiah(due)}`;}
}

function openEmergencyFundHistoryModal(){
  renderEmergencyFundHistoryModal();
  $('emergencyFundHistoryModal')?.classList.remove('hidden');
}
function closeEmergencyFundHistoryModal(){
  $('emergencyFundHistoryModal')?.classList.add('hidden');
}
function showEmergencyFundHistoryModal(){openEmergencyFundHistoryModal();}
function openEmergencySpendExpenseModal(){
  closeEmergencyFundHistoryModal();
  openTransactionModal({type:'expense',fundingSource:'emergency_fund'});
}
function openEmergencyTopupModal(){
  closeEmergencyFundHistoryModal();
  if($('efTopupDate'))$('efTopupDate').value=getLocalDateString();
  if($('efTopupMode'))$('efTopupMode').value='saldo_awal';
  if($('efTopupAmount'))$('efTopupAmount').value='';
  if($('efTopupPreview'))$('efTopupPreview').innerText='';
  if($('efTopupDesc'))$('efTopupDesc').value='';
  $('emergencyTopupModal')?.classList.remove('hidden');
  setTimeout(()=>{$('efTopupAmount')?.focus();},80);
}
function closeEmergencyTopupModal(){
  $('emergencyTopupModal')?.classList.add('hidden');
}
async function saveEmergencyTopup(){
  if(!emergencyFundTableReady){await loadEmergencyFundHistory().catch(()=>{});}
  if(!emergencyFundTableReady){showToast('Tabel emergency_fund_entries belum ada di Supabase. Jalankan SQL dulu.',6000);return;}
  const date=String($('efTopupDate')?.value||getLocalDateString()).slice(0,10);
  const mode=$('efTopupMode')?.value==='from_main'?'from_main':'saldo_awal';
  const amount=roundRp(getActualAmount($('efTopupAmount')?.value||''));
  const desc=String($('efTopupDesc')?.value||'').trim()||(mode==='from_main'?'Top up Dana Darurat dari Kas Utama':'Saldo awal / setoran terpisah Dana Darurat');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||amount<=0){showToast('Nominal atau tanggal tidak valid');return;}
  const baseId=Date.now()+66;
  const emId=baseId;
  const txId=mode==='from_main'?(baseId+1):null;
  let emInserted=false;
  try{
    await insertEmergencyFundEntry({
      id:emId,
      date,
      kind:'in',
      amount,
      month_key:date.slice(0,7),
      cutoff_date:'',
      is_auto_target:false,
      target_type:mode==='from_main'?'topup':'saldo_awal',
      description:desc,
      linked_tx_id:txId,
      linked_gold_id:null
    });
    emInserted=true;
    if(txId){
      const cat=await getEmergencyExpenseCategory();
      await saveTransaction({
        id:txId,
        date,
        description:`[DANA_DARURAT_MANUAL|REF:${emId}] ${desc}`,
        amount,
        type:'expense',
        category_id:cat?Number(cat.id):null,
        category_name:EMERGENCY_CATEGORY_NAME
      });
    }
    await Promise.all([loadTransactions(),loadEmergencyFundHistory()]);
    render();renderCashFisik();
    closeEmergencyTopupModal();
    openEmergencyFundHistoryModal();
    showToast(mode==='from_main'?`Dana Darurat +${formatRupiah(amount)} (dari Kas Utama)`:`Saldo Dana Darurat +${formatRupiah(amount)} tersimpan`);
  }catch(e){
    if(emInserted){try{await deleteEmergencyFundEntryById(emId);}catch(_){}}
    showToast('Gagal tambah Dana Darurat: '+(e.message||e),6000);
  }
}
function renderEmergencyFundHistoryModal(){
  const totals=getEmergencyFundTotals();
  if($('efModalBalance'))$('efModalBalance').innerText=formatRupiah(totals.balance);
  if($('efModalTotalIn'))$('efModalTotalIn').innerText=formatRupiah(totals.totalIn);
  if($('efModalTotalOut'))$('efModalTotalOut').innerText=formatRupiah(totals.totalOut);
  const box=$('emergencyFundHistoryList');if(!box)return;
  if(!emergencyFundTableReady){
    box.innerHTML='<div class="empty">Tabel <code>emergency_fund_entries</code> belum dibuat di Supabase. Jalankan file SQL dulu.</div>';
    return;
  }
  const rows=totals.rows||[];
  if(!rows.length){
    box.innerHTML='<div class="empty">Belum ada mutasi Dana Darurat</div>';
    return;
  }
  box.innerHTML=rows.map(r=>{
    const isOut=r.kind==='out';
    const badgeLabel=isOut?(r.target_type==='gold'?'Beli Emas':'Terpakai'):(r.is_auto_target?'Nabung 5%':(r.target_type==='topup'?'Dari Kas':'Saldo Awal'));
    const sign=isOut?'-':'+';
    const color=isOut?'var(--red)':'#15803d';
    return `<div class="item">
      <div class="left">
        <div class="icon ${isOut?'out':'in'}">${isOut?'-':'+'}</div>
        <div class="desc">
          <b>${escapeHtml(r.description||'Dana Darurat')}<span class="ef-source-badge">${escapeHtml(badgeLabel)}</span></b>
          <small>${escapeHtml(r.date)}</small>
        </div>
      </div>
      <div class="right history-action-stack">
        <b class="num" style="color:${color}">${sign}${formatRupiah(r.amount)}</b>
        <button class="x history-delete-btn" type="button" onclick="deleteEmergencyFundEntryWithPin(${Number(r.id)})" title="Hapus mutasi Dana Darurat">×</button>
      </div>
    </div>`;
  }).join('');
}
function deleteEmergencyFundEntryWithPin(id){
  const r=(emergencyFundHistory||[]).find(x=>Number(x.id)===Number(id));
  if(!r)return;
  if(r.linked_gold_id){
    showToast('Mutasi ini terhubung ke Beli Emas. Hapus lewat Riwayat Emas supaya saldo emas & Dana Darurat tetap sinkron.',5500);
    return;
  }
  openPasswordModal(async()=>{
    if(!confirm(`Hapus mutasi Dana Darurat "${r.description}" sebesar ${formatRupiah(r.amount)}?`))return;
    try{
      if(r.linked_tx_id){
        const linkedTx=(transactions||[]).find(t=>Number(t.id)===Number(r.linked_tx_id));
        if(linkedTx)await deleteTransactionFromDB(linkedTx.id).catch(()=>{});
      }
      await deleteEmergencyFundEntryById(r.id);
      await Promise.all([loadTransactions(),loadEmergencyFundHistory()]);
      render();renderCashFisik();renderEmergencyFundHistoryModal();
      showToast('Mutasi Dana Darurat dihapus');
    }catch(e){showToast('Gagal hapus Dana Darurat: '+(e.message||e));}
  });
}


// ============================================================
// DANA GAJI — Sistem Sisihkan Gaji Karyawan
// Penyisihan masuk Supabase (transaksi nyata, kategori Gaji & Bonus).
// Target per bulan disimpan di localStorage (setting angka, bukan uang).
// ============================================================
let salaryTargets=[];
async function loadSalaryTargets(){
  await ensureKasArchiveLoaded(false).catch(()=>{});
  const archivedTargets=Array.isArray(kasArchiveBundleCache?.tables?.salary_targets)?kasArchiveBundleCache.tables.salary_targets:[];
  if(!supabaseClient){
    salaryTargets=archivedTargets;
    return;
  }
  try{
    const {data,error}=await supabaseClient.from('salary_targets').select('*').eq('owner_id',OWNER_ID);
    const live=(!error&&Array.isArray(data))?data:[];
    salaryTargets=window.SamsungArchive
      ? window.SamsungArchive.mergeRows(archivedTargets,live,'month_key')
      : live;
  }catch(e){
    console.warn('loadSalaryTargets',e);
    if(archivedTargets.length&&!salaryTargets.length)salaryTargets=archivedTargets;
  }
}
function getSalaryFundTarget(monthKey){
  const mk=monthKey||getSalaryFundMonthKey();
  const found=salaryTargets.find(t=>t.month_key===mk);
  if(found) return Math.round(Number(found.target_amount||0));
  return 0;
}
// Ambil jumlah yang sudah disisihkan untuk fase bonus (tidak masuk expense)
function getBonusSaved(monthKey){
  const mk=monthKey||getSalaryFundMonthKey();
  const found=salaryTargets.find(t=>t.month_key===mk);
  return found?Math.max(0,Math.round(Number(found.bonus_saved||0))):0;
}
// Tambah jumlah bonus_saved ke salary_targets (bukan expense transaction)
async function addBonusSaved(amount){
  const mk=getSalaryFundMonthKey();
  if(!supabaseClient)return;
  const current=getBonusSaved(mk);
  const newVal=current+Math.round(Number(amount||0));
  const payload={owner_id:OWNER_ID,month_key:mk,bonus_saved:newVal,updated_at:new Date().toISOString()};
  const {error}=await supabaseClient.from('salary_targets').upsert(payload,{onConflict:'owner_id,month_key'});
  if(error)throw new Error(error.message);
  let existing=salaryTargets.find(t=>t.month_key===mk);
  if(existing)existing.bonus_saved=newVal;
  else salaryTargets.push(payload);
}
async function setSalaryFundTarget(amount){
  const n=Math.round(Number(amount||0));
  const mk=getSalaryFundMonthKey();
  if(!supabaseClient)return;
  const payload={owner_id:OWNER_ID, month_key:mk, target_amount:n, updated_at:new Date().toISOString()};
  const {error}=await supabaseClient.from('salary_targets').upsert(payload,{onConflict:'owner_id,month_key'});
  if(error) throw new Error(error.message);
  let existing=salaryTargets.find(t=>t.month_key===mk);
  if(existing) existing.target_amount=n;
  else salaryTargets.push(payload);
}
function getSalaryFundMonthKey(date){return String(date||getLocalDateString()).slice(0,7)}
function isSalaryFundTx(t={}){
  const desc=String(t&&t.description||'');
  return !!(t&&t.type==='expense'&&desc.startsWith(SALARY_FUND_PREFIX));
}
function getSalaryFundTxForMonth(monthKey){
  const mk=monthKey||getSalaryFundMonthKey();
  return (transactions||[]).filter(t=>isSalaryFundTx(t)&&String(t.description||'').includes(mk));
}
function getSalaryFundSaved(monthKey){
  return roundRp(getSalaryFundTxForMonth(monthKey||getSalaryFundMonthKey()).reduce((sum,t)=>sum+Number(t.amount||0),0));
}
// Total nominal memo "ambil bonus" (withdrawal staff) dalam bulan tertentu.
// Memo disimpan sbg transaksi amount=0 (murni display, tidak masuk hitungan kategori/expense),
// jadi nominalnya diambil dari teks deskripsi: "Memo {nama} ambil bonus {Rp xxx}"
function getMemoWithdrawnForMonth(monthKey){
  const mk=monthKey||getSalaryFundMonthKey();
  return (transactions||[]).filter(t=>{
    const d=String(t.description||'');
    return d.startsWith('Memo ')&&d.includes('ambil bonus')&&String(t.date||'').startsWith(mk);
  }).reduce((sum,t)=>{
    const m=String(t.description||'').match(/ambil bonus\s*Rp\s*([\d.,]+)/i);
    if(!m)return sum;
    const num=Number(m[1].replace(/[.,]/g,''));
    return sum+(isNaN(num)?0:num);
  },0);
}
// Ambil nilai AUTO-BONUS-STAFF real-time untuk bulan tertentu.
// Dikurangi memo (bonus yang sudah diambil langsung staff) khusus untuk kebutuhan
// Sisihkan Gaji / Dana Gaji Karyawan -- TIDAK mempengaruhi kategori/expense Gaji & Bonus.
function getAutoStaffBonus(monthKey){
  const mk=monthKey||getSalaryFundMonthKey();
  const tx=(transactions||[]).find(t=>String(t.description||'').startsWith(`[AUTO-BONUS-STAFF:${mk}]`));
  const gross=tx?Math.max(0,Math.round(Number(tx.amount||0))):0;
  const withdrawn=getMemoWithdrawnForMonth(mk);
  return Math.max(0,roundRp(gross-withdrawn));
}
// Hitung sisa yang perlu dikumpul:
// - Jika target gaji belum lunas: sisaTargetGaji + autoBonus (bonus selalu masuk hitungan penuh)
// - Jika target gaji sudah lunas: sisaBonus saja (dikurangi kelebihan manual savings)
function getSalaryFundDue(monthKey){
  const mk=monthKey||getSalaryFundMonthKey();
  const target=getSalaryFundTarget(mk);
  if(target<=0)return 0;
  const {totalDue}=getSalaryFundDueDetail(mk);
  return totalDue;
}
// Detail breakdown untuk keperluan render
function getSalaryFundDueDetail(monthKey){
  const mk=monthKey||getSalaryFundMonthKey();
  const target=getSalaryFundTarget(mk);
  const saved=getSalaryFundSaved(mk);
  const autoBonus=getAutoStaffBonus(mk);
  const bonusSaved=getBonusSaved(mk); // disisihkan di fase bonus (tidak masuk expense)
  const sisaTargetGaji=Math.max(0,target-saved);
  // sisaBonus: dikurangi bonus_saved (catatan fisik, bukan expense)
  const sisaBonus=Math.max(0,autoBonus-bonusSaved);
  const totalDue=roundRp(sisaTargetGaji+sisaBonus);
  const totalTarget=roundRp(target+autoBonus);
  return {target,autoBonus,saved,bonusSaved,sisaTargetGaji,sisaBonus,totalDue,totalTarget};
}
function getSalaryDaysLeft(){
  const today=getLocalDateString();
  const yr=Number(today.slice(0,4)),mo=Number(today.slice(5,7));
  const lastDay=new Date(yr,mo,0).getDate();
  const curDay=Number(today.slice(8,10));
  return Math.max(1,lastDay-curDay+1);
}
const SALARY_BOOST_RAMAI_START=20;  // cash fisik >= 20x idealDaily mulai dianggap 'ramai'
const SALARY_BOOST_RAMAI_FULL=40;   // cash fisik >= 40x idealDaily -> boost penuh (2x)
const SALARY_BOOST_MAX=2;           // boost maksimal 2x idealDaily
function computeSalaryHint(due,daysLeft,cashFisik){
  const idealDaily=due>0?roundRp(Math.ceil(due/daysLeft)):0;
  const safeCap=roundRp(Math.floor(Math.max(0,cashFisik)*0.10));
  if(due<=0)return{hint:0,idealDaily,safeCap,capped:false,boosted:false,boostMultiplier:1};
  if(safeCap<idealDaily){
    // Sepi: cash fisik hari ini gak cukup buat kejar target ideal -> sisihkan semampunya (10% cash)
    return{hint:safeCap,idealDaily,safeCap,capped:true,boosted:false,boostMultiplier:1};
  }
  // Cash fisik cukup. Cek apakah lagi ramai banget sampai layak di-boost biar due kekejar lebih cepat.
  const ratio=idealDaily>0?cashFisik/idealDaily:0;
  let boostMultiplier=1;
  if(ratio>SALARY_BOOST_RAMAI_START){
    const progress=Math.min(1,(ratio-SALARY_BOOST_RAMAI_START)/(SALARY_BOOST_RAMAI_FULL-SALARY_BOOST_RAMAI_START));
    boostMultiplier=1+progress*(SALARY_BOOST_MAX-1);
  }
  const boosted=boostMultiplier>1.001;
  const boostedAmount=roundRp(Math.ceil(idealDaily*boostMultiplier));
  const hint=Math.min(boostedAmount,safeCap,due);
  return{hint,idealDaily,safeCap,capped:false,boosted,boostMultiplier};
}
function getSalaryDailyHint(monthKey){
  const due=getSalaryFundDue(monthKey||getSalaryFundMonthKey());
  if(due<=0)return 0;
  const daysLeft=getSalaryDaysLeft();
  const cashFisik=getTodayCashFisikData().cashFisik;
  return computeSalaryHint(due,daysLeft,cashFisik).hint;
}
function getSalaryDailyHintDetail(monthKey){
  const due=getSalaryFundDue(monthKey||getSalaryFundMonthKey());
  const daysLeft=getSalaryDaysLeft();
  const cashFisik=getTodayCashFisikData().cashFisik;
  const {hint,idealDaily,capped,boosted,boostMultiplier}=computeSalaryHint(due,daysLeft,cashFisik);
  return {hint,idealDaily,cashFisik,capped,boosted,boostMultiplier,daysLeft};
}
async function getSalaryCategory(){
  // Cari kategori yang persis sama namanya (case-insensitive).
  let cat=(expenseCategories||[]).find(c=>String(c.name||'').toLowerCase()===SALARY_CATEGORY_NAME.toLowerCase());
  if(!cat){
    await loadExpenseCategories().catch(()=>{});
    cat=(expenseCategories||[]).find(c=>String(c.name||'').toLowerCase()===SALARY_CATEGORY_NAME.toLowerCase());
  }
  // Kalau kategori belum ada sama sekali, fallback ke Lainnya agar tidak error.
  return cat||getDefaultExpenseCategory()||null;
}
function renderSalaryFundSection(){
  const monthKey=getSalaryFundMonthKey();
  const target=getSalaryFundTarget();
  const autoBonus=getAutoStaffBonus(monthKey);
  const totalTarget=roundRp(target+autoBonus);
  const saved=getSalaryFundSaved(monthKey);
  const due=getSalaryFundDue(monthKey);
  const detail=getSalaryDailyHintDetail(monthKey);
  const {hint,cashFisik,capped,boosted,daysLeft}=detail;
  // Progress berdasarkan total target (gaji + bonus)
  const pct=totalTarget>0?Math.min(100,Math.round(((totalTarget-due)/totalTarget)*100)):0;
  if($('salaryFundAmountLarge'))$('salaryFundAmountLarge').innerText=formatRupiah(saved);
  if($('salaryFundProgressFill'))$('salaryFundProgressFill').style.width=pct+'%';
  if($('salaryFundProgressPct'))$('salaryFundProgressPct').innerText=pct+'%';
  if($('salaryFundProgressLabel'))$('salaryFundProgressLabel').innerText='Target: '+formatRupiah(totalTarget);
  // Tampilkan breakdown bonus di bawah progress (elemen terpisah)
  const bonusLineEl=$('salaryFundBonusLine');
  if(bonusLineEl){
    if(autoBonus>0){
      bonusLineEl.innerHTML='Gaji <b>'+formatRupiah(target)+'</b> + Bonus Staff <b style="color:#059669">'+formatRupiah(autoBonus)+'</b> <span style="font-size:10px;background:#d1fae5;color:#065f46;border-radius:4px;padding:1px 4px">real-time</span>';
      bonusLineEl.style.display='block';
    }else{
      bonusLineEl.style.display='none';
    }
  }
  
  if($('miniSalaryPct'))$('miniSalaryPct').innerText=pct+'%';
  if($('miniSalaryFill'))$('miniSalaryFill').style.width=pct+'%';

  if($('salaryFundSavedDisplay'))$('salaryFundSavedDisplay').innerText=formatRupiah(saved);
  if($('salaryFundDueDisplay'))$('salaryFundDueDisplay').innerText=formatRupiah(due);
  if($('salaryFundDailyHint'))$('salaryFundDailyHint').innerText=formatRupiah(hint);
  if($('salaryFundDaysLeft'))$('salaryFundDaysLeft').innerText=daysLeft+' hari';
  const statusEl=$('salaryFundStatusText'),btn=$('paySalaryFundBtn');
  if(target<=0){
    if(statusEl)statusEl.innerText='Set target gaji dulu via tombol Sisihkan';
    if(btn){btn.disabled=false;btn.style.opacity=1;}
  }else if(due<=0){
    if(statusEl)statusEl.innerText='Dana Gaji bulan '+monthKey+' sudah aman \u2713';
    if(btn){btn.disabled=false;btn.style.opacity=1;}
  }else{
    if(statusEl)statusEl.innerText='Terkumpul '+formatRupiah(saved)+' \xb7 Kurang '+formatRupiah(due);
    if(btn){btn.disabled=false;btn.style.opacity=1;}
  }
  if($('salaryFundBasisInfo')){
    if(target<=0){
      $('salaryFundBasisInfo').innerText='Tap Sisihkan untuk set target gaji per bulan dan mulai menyisihkan.';
    }else if(due<=0){
      $('salaryFundBasisInfo').innerText='Target gaji bulan ini sudah terpenuhi. Kerja keras terbayar! \u2728';
    }else{
      if(hint>0){
        const cashInfo=" \xb7 Cash fisik: "+formatRupiah(cashFisik);
        const cappedInfo=capped?" (disesuaikan, bukan dipaksakan)":"";
        let basisInfo;
        if(capped)basisInfo=" \xb7 Dibatasi maks 10% cash fisik";
        else if(boosted)basisInfo=" \xb7 Lagi ramai, dinaikkan biar kekejar lebih cepat";
        else basisInfo=" \xb7 Sesuai target harian";
        $('salaryFundBasisInfo').innerText="Saran hari ini: "+formatRupiah(hint)+cappedInfo+basisInfo+cashInfo+" \xb7 Sisa "+daysLeft+" hari.";
      }else{
        $('salaryFundBasisInfo').innerText="Belum ada cash fisik hari ini. Kumpulkan profit dulu (saran 10%). Sisa "+daysLeft+" hari.";
      }
    }
  }
}
function renderSalaryFundModal(){
  const monthKey=getSalaryFundMonthKey();
  const target=getSalaryFundTarget();
  const autoBonus=getAutoStaffBonus(monthKey);
  const totalTarget=roundRp(target+autoBonus);
  const saved=getSalaryFundSaved(monthKey);
  const due=getSalaryFundDue(monthKey);
  const dueDetail=getSalaryFundDueDetail(monthKey);
  const detail=getSalaryDailyHintDetail(monthKey);
  const {hint,idealDaily,cashFisik,capped,boosted,daysLeft}=detail;
  // Progress: berapa persen total target yang sudah tercapai
  const pct=totalTarget>0?Math.min(100,Math.round(((totalTarget-due)/totalTarget)*100)):0;
  if($('salaryModalMonthKey'))$('salaryModalMonthKey').innerText=monthKey;
  if($('salaryModalSaved'))$('salaryModalSaved').innerText=formatRupiah(saved);
  // TARGET tampilkan total (gaji + bonus)
  if($('salaryModalTarget'))$('salaryModalTarget').innerText=formatRupiah(totalTarget);
  if($('salaryModalDue'))$('salaryModalDue').innerText=formatRupiah(due);
  if($('salaryModalProgressFill'))$('salaryModalProgressFill').style.width=pct+'%';
  // Tampilkan info breakdown bonus staff
  const bonusInfoEl=$('salaryModalBonusInfo');
  if(bonusInfoEl){
    if(autoBonus>0){
      const gajiOk=saved>=target&&target>0;
      bonusInfoEl.innerHTML=`<span style="color:#6d28d9;font-weight:700">Gaji: ${formatRupiah(target)}</span> <span style="color:#9ca3af">+</span> <span style="color:#059669;font-weight:700">Bonus Staff: ${formatRupiah(autoBonus)} <span style="font-size:10px;background:#d1fae5;color:#065f46;border-radius:4px;padding:1px 4px">real-time</span></span>`;
      bonusInfoEl.style.display='block';
    }else if(target>0){
      bonusInfoEl.innerHTML=`<span style="color:#6d28d9;font-weight:700">Gaji: ${formatRupiah(target)}</span> <span style="color:#9ca3af;font-size:11px">(Belum ada Bonus Staff bulan ini)</span>`;
      bonusInfoEl.style.display='block';
    }else{
      bonusInfoEl.style.display='none';
    }
  }
  const hintBox=$('salaryModalHintBox'),hintTxt=$('salaryModalHintText');
  if(hintBox&&hintTxt){
    if(target>0&&due>0){
      if(hint>0){
        const gajiLunas=saved>=target;
        let msg;
        if(gajiLunas){
          // Target gaji sudah lunas, saran dari sisa bonus
          msg="Sisihkan "+formatRupiah(hint)+" hari ini \xb7 (Target gaji sudah lunas! Sisa dari Bonus Staff: "+formatRupiah(dueDetail.sisaBonus)+")";
        }else{
          // Target gaji belum lunas: breakdown saran
          msg="Sisihkan "+formatRupiah(hint)+" hari ini \xb7 (Sisa gaji: "+formatRupiah(dueDetail.sisaTargetGaji)+" + Bonus staff: "+formatRupiah(autoBonus)+")";
        }
        if(capped){
          msg+=" \xb7 Disesuaikan dari cash fisik "+formatRupiah(cashFisik)+" (10%). Idealnya "+formatRupiah(idealDaily)+"/hari.";
        }else if(boosted){
          msg+=" \xb7 Lagi ramai (cash fisik "+formatRupiah(cashFisik)+"), dinaikkan dari "+formatRupiah(idealDaily)+"/hari biar cepat kekejar.";
        }else{
          msg+=" \xb7 Sesuai target harian agar tercapai dalam "+daysLeft+" hari (cash fisik: "+formatRupiah(cashFisik)+").";
        }
        hintTxt.innerText=msg;
        hintBox.style.display='block';
      }else{
        hintTxt.innerText="Belum ada cash fisik hari ini. Kumpulkan profit dulu untuk bisa menyisihkan gaji (saran 10% dari cash fisik).";
        hintBox.style.display='block';
      }
    }else if(due<=0&&target>0){
      hintTxt.innerText="Target bulan ini sudah terpenuhi. Kamu bisa sisihkan lebih awal untuk bulan depan. \u2728";
      hintBox.style.display='block';
    }else{
      hintBox.style.display='none';
    }
  }
  // Pre-fill target input jika sudah ada
  const targetInp=$('salaryFundTargetInput');
  if(targetInp&&target>0&&!targetInp.value)targetInp.value=String(target);
  // Render riwayat penyisihan bulan ini
  const histList=$('salaryFundHistoryList'),histCount=$('salaryFundHistoryCount');
  const rows=getSalaryFundTxForMonth(monthKey).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  const bonusSaved=dueDetail.bonusSaved||0;
  const totalRows=rows.length+(bonusSaved>0?1:0);
  if(histCount)histCount.innerText=totalRows+' data';
  if(histList){
    let html='';
    if(bonusSaved>0){
      html+=`<div class="item" style="border-color:#bbf7d0;background:#f0fdf4;display:flex;justify-content:space-between;align-items:center;gap:8px"><div style="flex:1;min-width:0"><b style="font-size:12px;color:#059669">Fase Bonus (Akumulasi)</b><div class="small" style="color:#059669;margin-top:1px">Disisihkan untuk Bonus Staff (tidak masuk pengeluaran)</div></div><b class="num" style="color:#059669">${formatRupiah(bonusSaved)}</b><button onclick="resetBonusSaved()" title="Hapus catatan bonus" style="flex-shrink:0;background:transparent;border:1.5px solid #6ee7b7;color:#059669;border-radius:50%;width:28px;height:28px;font-size:15px;cursor:pointer;line-height:1;padding:0" onmouseover="this.style.background='#d1fae5'" onmouseout="this.style.background='transparent'">&times;</button></div>`;
    }
    if(!rows.length&&!bonusSaved){
      html='<div class="empty" style="color:#7c3aed">Belum ada penyisihan bulan ini.</div>';
    }else{
      html+=rows.map(t=>`<div class="item" style="border-color:#e9d5ff;display:flex;justify-content:space-between;align-items:center"><div><b style="font-size:12px;color:#7c3aed">${escapeHtml(t.date)}</b><div class="small" style="color:#6b7280;margin-top:1px">Disisihkan</div></div><b class="num" style="color:#7c3aed">${formatRupiah(Number(t.amount||0))}</b></div>`).join('');
    }
    histList.innerHTML=html;
  }
}
function openSalaryFundModal(){
  renderSalaryFundModal();
  const modal=$('salaryFundModal');
  if(modal)modal.classList.remove('hidden');
  bindGlobalKeyboardFix();
}
async function resetBonusSaved(){
  if(!confirm('Hapus catatan Fase Bonus sebesar ini? Sisa bonus staff akan kembali penuh.'))return;
  const mk=getSalaryFundMonthKey();
  if(!supabaseClient)return;
  try{
    const payload={owner_id:OWNER_ID,month_key:mk,bonus_saved:0,updated_at:new Date().toISOString()};
    const {error}=await supabaseClient.from('salary_targets').upsert(payload,{onConflict:'owner_id,month_key'});
    if(error)throw new Error(error.message);
    const existing=salaryTargets.find(t=>t.month_key===mk);
    if(existing)existing.bonus_saved=0;
    await loadSalaryTargets();
    renderSalaryFundSection();
    renderSalaryFundModal();
    showToast('Catatan bonus dihapus');
  }catch(e){
    showToast('Gagal hapus: '+(e.message||e),4000);
  }
}
function closeSalaryFundModal(){
  const modal=$('salaryFundModal');
  if(modal)modal.classList.add('hidden');
  const amtInp=$('salaryFundAmountInput');
  if(amtInp){amtInp.value='';}
  if($('salaryFundAmountPreview'))$('salaryFundAmountPreview').innerText='';
}
async function saveSalaryFundTarget(){
  const inp=$('salaryFundTargetInput');
  if(!inp)return;
  const val=getActualAmount(inp.value);
  if(val<=0){showToast('Isi nominal target gaji dulu');inp.focus();return;}
  const btn=$('saveSalaryTargetBtn') || inp.nextElementSibling;
  if(btn) btn.disabled=true;
  try{
    await setSalaryFundTarget(val);
    renderSalaryFundSection();
    renderSalaryFundModal();
    showToast('Target gaji '+getSalaryFundMonthKey()+' disimpan: '+formatRupiah(val));
  }catch(e){
    showToast('Gagal simpan target: '+e.message);
  }finally{
    if(btn) btn.disabled=false;
  }
}
async function saveSalaryFundEntry(){
  const amtInp=$('salaryFundAmountInput');
  if(!amtInp)return;
  const amount=getActualAmount(amtInp.value);
  if(amount<=0){showToast('Isi nominal yang disisihkan');amtInp.focus();return;}
  const monthKey=getSalaryFundMonthKey();
  const target=getSalaryFundTarget(monthKey);
  const saved=getSalaryFundSaved(monthKey);
  const btn=$('saveSalaryFundBtn');
  if(btn){btn.disabled=true;btn.innerText='Menyimpan...';}
  try{
    // Cek apakah target gaji sudah tercapai
    const gajiSudahLunas=(target>0&&saved>=target);
    if(gajiSudahLunas){
      // Fase bonus: simpan ke bonus_saved di salary_targets, BUKAN expense transaction
      // (auto bonus sudah otomatis terhitung sebagai pengeluaran, jangan double)
      await addBonusSaved(amount);
      await loadSalaryTargets();
      renderSalaryFundSection();
      renderSalaryFundModal();
      if(amtInp){amtInp.value='';}
      if($('salaryFundAmountPreview'))$('salaryFundAmountPreview').innerText='';
      showToast('Dicatat: Rp '+formatRupiah(amount)+' untuk Bonus Staff (bukan pengeluaran)');
    }else{
      // Fase gaji: simpan sebagai expense transaction seperti biasa
      const cat=await getSalaryCategory();
      const desc=`${SALARY_FUND_PREFIX}${monthKey}] Sisihkan Dana Gaji`;
      const tx={
        id:Date.now()+Math.floor(Math.random()*999),
        date:getLocalDateString(),
        description:desc,
        amount,
        type:'expense',
        category_id:cat?Number(cat.id):null,
        category_name:cat?cat.name:SALARY_CATEGORY_NAME
      };
      await saveTransaction(tx);
      await loadTransactions();
      render();
      renderSalaryFundSection();
      renderSalaryFundModal();
      if(amtInp){amtInp.value='';}
      if($('salaryFundAmountPreview'))$('salaryFundAmountPreview').innerText='';
      showToast('Penyisihan tersimpan: '+formatRupiah(amount));
    }
  }catch(e){
    showToast('Gagal simpan penyisihan: '+(e.message||e),5000);
  }finally{
    if(btn){btn.disabled=false;btn.innerText='💾 Sisihkan';}
  }
}
function handleSalaryTargetPreview(inp){
  const v=getActualAmount(inp.value);
  const el=$('salaryFundTargetPreview');
  if(el)el.innerText=v>0?formatRupiah(v):'';
}
function handleSalaryAmountPreview(inp){
  const v=getActualAmount(inp.value);
  const el=$('salaryFundAmountPreview');
  if(el)el.innerText=v>0?formatRupiah(v):'';
}
// ============================================================


async function fetchPersonalTableRows(table){
  const step=1000;
  let all=[],from=0;
  while(true){
    const {data,error}=await supabaseClient
      .from(table)
      .select('*')
      .eq('owner_id',OWNER_ID)
      .order('id',{ascending:false})
      .range(from,from+step-1);
    if(error)throw error;
    if(data&&data.length)all.push(...data);
    if(!data||data.length<step)break;
    from+=step;
  }
  return all;
}
async function loadTransactions(){
  try{localStorage.removeItem('rh_tx_cache');}catch(e){}
  await ensureKasArchiveLoaded(false).catch(()=>{});
  const [data1, data2] = await Promise.all([
    fetchPersonalTableRows('transactions'),
    fetchPersonalTableRows('manual_incomes')
  ]);
  const liveData = [...(data1||[]), ...(data2||[])];
  const archivedData = [
    ...(kasArchiveBundleCache?.tables?.transactions||[]),
    ...(kasArchiveBundleCache?.tables?.manual_incomes||[])
  ];
  const allData = window.SamsungArchive
    ? window.SamsungArchive.mergeRows(archivedData, liveData, 'id', { markArchivedOnly: true })
    : liveData;
  allData.sort((a,b) => {
    const da=String(a.date||''), db=String(b.date||'');
    if(da !== db) return db.localeCompare(da);
    return Number(b.id||0) - Number(a.id||0);
  });
  transactions=allData.map(r=>({
    id:Number(r.id),
    date:r.date,
    description:r.description,
    amount:Number(r.amount||0),
    type:r.type,
    category_id:r.category_id||null,
    category_name:r.category_name||'',
    _fromSamsungArchive:Boolean(r._fromSamsungArchive)
  }));
  return transactions;
}
async function saveTransaction(t){
  const isManualIncome = (t.type === 'income' && !isFirebaseUploaded(t) && !t.__firebasePreview && !isCashDrawerAdjustmentTx(t));
  const table = isManualIncome ? 'manual_incomes' : 'transactions';
  const{error}=await supabaseClient.from(table).insert({...t,owner_id:OWNER_ID});
  if(error)throw error;
}
async function deleteTransactionFromDB(id){
  const t = transactions.find(x => x.id === id);
  const isManualIncome = t && (t.type === 'income' && !isFirebaseUploaded(t) && !t.__firebasePreview && !isCashDrawerAdjustmentTx(t));
  const table = isManualIncome ? 'manual_incomes' : 'transactions';
  const{error}=await supabaseClient.from(table).delete().eq('owner_id',OWNER_ID).eq('id',id);
  if(error)throw error;
}
async function cleanupSettledDebtAndReceivables(){
  if(!supabaseClient)return;
  // 1. Bersihkan transaksi Hutang Uang untuk pihak yang saldonya sudah LUNAS (active <= 0)
  const summary=getDebtSummary(transactions);
  const activePersons=new Set((summary.persons||[]).filter(p=>p.active>0).map(p=>String(p.name||'').trim().toLowerCase()));
  const settledIds=(transactions||[]).filter(t=>{
    if(!isDebtTx(t))return false;
    const raw=cleanDebtDesc(t.description||'').split(' - ')[0].trim()||'Lainnya';
    return !activePersons.has(raw.toLowerCase());
  }).map(t=>Number(t.id)).filter(n=>Number.isFinite(n)&&n>0);
  for(let i=0;i<settledIds.length;i+=200){
    const {error}=await supabaseClient.from('transactions').delete().eq('owner_id',OWNER_ID).in('id',settledIds.slice(i,i+200));
    if(error)console.warn('Hapus hutang lunas info:',error);
  }
  const settledSet=new Set(settledIds);
  transactions=(transactions||[]).filter(t=>!settledSet.has(Number(t.id)));
  // 2. Bersihkan Buku Piutang yang sudah LUNAS (status === 'paid'), pertahankan yang belum lunas
  try{
    const {error}=await supabaseClient.from('receivables').delete().eq('owner_id',OWNER_ID).eq('status','paid');
    if(error)console.warn('Hapus piutang lunas info:',error);
  }catch(e){}
}
async function clearManualTransactions(){
  const manualRows=transactions.filter(t=>!isFirebaseUploaded(t)&&!isAutoQrisCashOut(t)&&!isDebtTx(t));
  for(const t of manualRows){
    const isManualIncome = (t.type === 'income' && !isFirebaseUploaded(t) && !t.__firebasePreview && !isCashDrawerAdjustmentTx(t));
    const table = isManualIncome ? 'manual_incomes' : 'transactions';
    const{error}=await supabaseClient.from(table).delete().eq('owner_id',OWNER_ID).eq('id',t.id);
    if(error)throw error;
  }
  await cleanupSettledDebtAndReceivables();
}
async function clearAllTransactions(){
  // Reset FULL: hapus semua transaksi Server Pusat, termasuk data Server Pusat sync/LOCK, cash out, dan ops.
  return clearFullSupabaseData();
}
async function clearPreviousMonthsSupabaseData(curMk){
  if(!supabaseClient)throw new Error('Supabase belum aktif');
  const monthStart=`${curMk}-01`;
  const failedTables=[];
  const ops=[
    supabaseClient.from('transactions').delete().eq('owner_id',OWNER_ID).lt('date',monthStart).neq('type',DEBT_IN_TYPE).neq('type',DEBT_PAY_TYPE).then(({error})=>{if(error)failedTables.push('transactions')}),
    supabaseClient.from('manual_incomes').delete().eq('owner_id',OWNER_ID).lt('date',monthStart).then(({error})=>{if(error)failedTables.push('manual_incomes')}),
    supabaseClient.from('zakat_history').delete().eq('owner_id',OWNER_ID).lt('date',monthStart).then(({error})=>{if(error)failedTables.push('zakat_history')}),
    supabaseClient.from(CASH_DRAWER_TABLE).delete().eq('owner_id',OWNER_ID).lt('date_key',monthStart).then(({error})=>{if(error)failedTables.push(CASH_DRAWER_TABLE)}),
    supabaseClient.from('salary_targets').delete().eq('owner_id',OWNER_ID).lt('month_key',curMk).then(({error})=>{if(error)failedTables.push('salary_targets')})
  ];
  await Promise.all(ops);
  if(failedTables.length){
    throw new Error('Sebagian tabel bulan lalu gagal dihapus ('+failedTables.join(', ')+')');
  }
}
async function clearFullSupabaseData(){
  if(!supabaseClient)throw new Error('Supabase belum aktif');

  // TABEL YANG DILINDUNGI & TIDAK BOLEH DIHAPUS PENUH:
  const PROTECTED_TABLES = new Set([
    'emergency_fund_entries',
    'gold_purchases',
    'opening_balances',
    'auto_debit_settings',
    'expense_categories',
    'receivables'
  ]);

  // TABEL OPERASIONAL YANG DIKOSONGKAN SAAT FULL RESET:
  const DELETABLE_TABLES = [
    'transactions',
    'manual_incomes',
    'zakat_history',
    CASH_DRAWER_TABLE, // 'cash_drawer_audits'
    'salary_targets'
  ];

  // Pengecekan keamanan ketat: pastikan tabel terlindungi tidak pernah terhapus
  for(const table of DELETABLE_TABLES){
    if(PROTECTED_TABLES.has(table)){
      throw new Error('Tabel ' + table + ' dilindungi dan tidak boleh dihapus!');
    }
  }

  const failedTables = [];
  for(const table of DELETABLE_TABLES){
    try{
      if(table==='transactions'){
        // Hapus transaksi non-hutang; hutang belum lunas tetap dipertahankan dan hutang lunas dibersihkan terpisah
        const { error } = await supabaseClient
          .from('transactions')
          .delete()
          .eq('owner_id', OWNER_ID)
          .neq('type', DEBT_IN_TYPE)
          .neq('type', DEBT_PAY_TYPE);
        if(error){
          console.warn('Hapus data transactions info:', error);
          failedTables.push(table);
        }
        continue;
      }
      const { error } = await supabaseClient.from(table).delete().eq('owner_id', OWNER_ID);
      if(error){
        console.warn('Hapus data ' + table + ' info:', error);
        failedTables.push(table);
      }
    }catch(err){
      console.warn('Gagal hapus tabel ' + table + ':', err);
      failedTables.push(table);
    }
  }

  await cleanupSettledDebtAndReceivables();

  // Muat ulang kategori, auto debit, buku piutang, dana darurat, & emas agar data terlindungi tetap tampil
  try{
    await loadExpenseCategories();
    await ensureDefaultExpenseCategories();
    await loadExpenseCategories();
  }catch(e){console.warn('Kategori tetap dipertahankan, tapi gagal dimuat ulang:',e);}

  try{await loadReceivables();}catch(e){}
  try{await loadEmergencyFundHistory();}catch(e){}
  try{await loadOpeningBalances();}catch(e){}
  try{await loadGoldPurchases();}catch(e){}
  try{await loadAutoDebitSettings();}catch(e){}
  if(failedTables.length){
    throw new Error('Sebagian tabel gagal dihapus (' + failedTables.join(', ') + '). Data terlindungi tetap aman.');
  }
}
function resetLocalAfterFullDelete(){
  transactions=(transactions||[]).filter(isDebtTx);
  zakatHistory=[];
  persistZakatLocal([]);
  // emergencyFundHistory (emergency_fund_entries) & goldPurchases (gold_purchases) DILINDUNGI & TIDAK direset!
  cashDrawerAudits=[];
  // auto_debit_settings, expense_categories, receivables (Buku Piutang), & transaksi Hutang Uang TIDAK direset
  pendingFirebaseUploads=[];
  firebaseIncomeRows=[];
  firebaseIncomeTotal=0;
  todayFirebaseIncomeRows=[];
  todayFirebaseIncomeTotal=0;
  if($('pendingUploadList'))$('pendingUploadList').innerHTML='';
  if($('pendingUploadSummary'))$('pendingUploadSummary').innerText='Belum ada scan setelah reset full.';
  if($('pendingScanStatus'))$('pendingScanStatus').innerText='Idle';
}
async function importTransactions(newTransactions, opts={}){
  // Import manual transaksi (+ opsional SERVER LOCK & Auto-QRIS saat restore dari XLSX setelah full reset)
  const includeServerLock=opts&&opts.includeServerLock===true;
  await clearManualTransactions();
  const catIdByName=new Map((expenseCategories||[]).map(c=>[String(c.name||'').trim().toLowerCase(),c.id]));
  const existingFbDates=new Set((transactions||[]).filter(t=>isFirebaseUploaded(t)&&!t.__firebasePreview).map(t=>String(t.date||'').slice(0,10)));
  const existingAutoQrisSig=new Set((transactions||[]).filter(isAutoQrisCashOut).map(t=>`${String(t.date||'').slice(0,10)}|${Math.round(Number(t.amount||0))}|${cleanCashOutDesc(t.description)}`));
  const existingDebtSig=new Set((transactions||[]).filter(isDebtTx).map(t=>`${String(t.date||'').slice(0,10)}|${t.type}|${Math.round(Number(t.amount||0))}|${cleanDebtDesc(t.description)}`));
  const rowsToRestore=(newTransactions||[]).filter(t=>{
    if(!t)return false;
    if(isFirebaseUploaded(t)){
      if(!includeServerLock)return false;
      const d=String(t.date||'').slice(0,10);
      if(!d||existingFbDates.has(d))return false;
      existingFbDates.add(d);
      return true;
    }
    if(isAutoQrisCashOut(t)){
      const sig=`${String(t.date||'').slice(0,10)}|${Math.round(Number(t.amount||0))}|${cleanCashOutDesc(t.description)}`;
      if(existingAutoQrisSig.has(sig))return false;
      existingAutoQrisSig.add(sig);
    }
    if(isDebtTx(t)){
      const sig=`${String(t.date||'').slice(0,10)}|${t.type}|${Math.round(Number(t.amount||0))}|${cleanDebtDesc(t.description)}`;
      if(existingDebtSig.has(sig))return false;
      existingDebtSig.add(sig);
    }
    return true;
  });
  const mapRow=t=>{
    const catName=String(t.category_name||'').trim();
    const resolvedCatId=t.category_id||catIdByName.get(catName.toLowerCase())||null;
    return {id:t.id,owner_id:OWNER_ID,date:t.date,description:t.description,amount:Number(t.amount||0),type:t.type,category_id:resolvedCatId,category_name:catName};
  };
  const isManualIncomeRow=t=>(t.type==='income'&&!isFirebaseUploaded(t)&&!t.__firebasePreview&&!isCashDrawerAdjustmentTx(t));
  const manualIncomeRows=rowsToRestore.filter(isManualIncomeRow).map(mapRow);
  const regularTxRows=rowsToRestore.filter(t=>!isManualIncomeRow(t)).map(mapRow);
  for(let i=0;i<regularTxRows.length;i+=200){
    const{error}=await supabaseClient.from('transactions').upsert(regularTxRows.slice(i,i+200),{onConflict:'id'});
    if(error)throw error;
  }
  for(let i=0;i<manualIncomeRows.length;i+=200){
    const{error}=await supabaseClient.from('manual_incomes').upsert(manualIncomeRows.slice(i,i+200),{onConflict:'id'});
    if(error)throw error;
  }
}
function getLocalDateString(date=new Date()){
  // Pakai tanggal WIB agar sama dengan aplikasi kasir Server Pusat utama.
  return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
}
function isLastDayOfMonth(dateStr) {
  if(!dateStr)return false;
  const parts=dateStr.split('-');
  if(parts.length!==3)return false;
  const y=parseInt(parts[0],10);
  const m=parseInt(parts[1],10);
  const d=parseInt(parts[2],10);
  const lastDay=new Date(y,m,0).getDate();
  return d===lastDay;
}
function getFirebaseRecordDateKey(t){
  if(!t)return '';
  if(t.dateKey)return String(t.dateKey).slice(0,10);
  if(t.date)return String(t.date).slice(0,10);
  if(typeof t.time==='string'&&t.time.length>=10)return t.time.slice(0,10);
  if(typeof t.createdAt==='string'&&t.createdAt.length>=10)return t.createdAt.slice(0,10);
  if(t.createdAt&&typeof t.createdAt.toDate==='function')return getLocalDateString(t.createdAt.toDate());
  if(Number(t.createdAtMs||0))return getLocalDateString(new Date(Number(t.createdAtMs)));
  // Index versi baru tetap pakai createdAtMs, tapi beberapa backup/data lama masih menyimpan timestamp angka.
  if(Number(t.timestamp||0))return getLocalDateString(new Date(Number(t.timestamp)));
  return '';
}
function isFirebaseRecordDeleted(t){return t&&(t.deleted===true||t.deleted==='true'||t.isDeleted===true||t.isDeleted==='true'||t.canceled===true||t.canceled==='true'||t.cancelled===true||t.cancelled==='true'||['deleted','canceled','cancelled'].includes(String(t.status||'').toLowerCase()))}
function isTruthyServerFlag(value){return value===true||value===1||String(value||'').toLowerCase()==='true'||String(value||'')==='1'}
function isTrialServerRecord(t){
  if(!t)return false;
  const accountType=String(t.accountType||t.account_type||t.mode||'').toLowerCase();
  return isTruthyServerFlag(t.isDummy)||
    isTruthyServerFlag(t.is_dummy)||
    isTruthyServerFlag(t.dummy)||
    isTruthyServerFlag(t.trialMode)||
    isTruthyServerFlag(t.trial_mode)||
    isTruthyServerFlag(t.excludeFromReports)||
    isTruthyServerFlag(t.exclude_from_reports)||
    accountType==='dummy'||
    accountType==='trial';
}
function isDigitalServerTx(t={}){
  return Boolean(t&&(t.isPpob===true||t.isZidstore===true||t.provider==='zidstore'||t.type==='ppob'||t.type==='zidstore'||t.category==='ppob'||t.source==='ppob_transaction'||t.source==='zidstore_transaction'));
}
/** Menentukan transaksi PPOB/ZidStore yang belum sukses atau belum dibayar agar tidak masuk omset/bonus/auto-cashout. */
function isUnsettledDigitalServerTx(t={}){
  if(!isDigitalServerTx(t))return false;
  const st=String(t.status||'').toLowerCase().trim();
  const rc=String(t.rc||'').trim();
  const paySt=String(t.paymentStatus||t.payment_status||'').toLowerCase().trim();
  const txSucceeded=(st==='sukses'||st==='success'||rc==='00');
  if(!txSucceeded)return true;
  return Boolean(paySt&&paySt!=='success');
}
function isValidServerPusatTx(t){
  return Boolean(t&&!isFirebaseRecordDeleted(t)&&!isTrialServerRecord(t)&&!isUnsettledDigitalServerTx(t));
}
function normalizeFirebaseRows(rows){
  return (rows||[])
    .map(t=>({...t,dateKey:getFirebaseRecordDateKey(t),amount:Number(t.amount||0)}))
    .filter(t=>t.dateKey&&isValidServerPusatTx(t));
}
function wibDayStartMs(date){return new Date(`${date}T00:00:00+07:00`).getTime()}
function wibDayEndMs(date){return new Date(`${date}T23:59:59+07:00`).getTime()}
const SERVER_PUSAT_RANGE_LIMIT=1500;
async function fetchFirebaseRowsByRange(start,end){
  if(!serverPusatClient)return [];
  const merged={};
  const addRows=(rows=[])=>rows.forEach(r=>{
    const body=(r&&r.data&&typeof r.data==='object')?r.data:r;
    const rid=String(r?.id||body?.id||'');
    if(rid)merged[rid]={id:rid,_docId:rid,...body};
  });
  const rangeQuery=async(field,from,to)=>{
    const path=`data->>${field}`;
    let allData=[];
    let startRange=0;
    const step=1000;
    while(true){
      const {data,error}=await serverPusatClient.from('transactions').select('id,data').gte(path,String(from)).lte(path,String(to)).range(startRange,startRange+step-1);
      if(error)throw error;
      if(data)allData.push(...data);
      if(!data||data.length<step)break;
      startRange+=step;
    }
    addRows(allData);
  };
  const errors=[];
  await Promise.allSettled([
    rangeQuery('dateKey',start,end),
    rangeQuery('createdAtMs',wibDayStartMs(start),wibDayEndMs(end)),
    rangeQuery('timestamp',wibDayStartMs(start),wibDayEndMs(end))
  ]).then(results=>results.forEach(r=>{if(r.status==='rejected')errors.push(r.reason)}));
  if(!Object.keys(merged).length&&errors.length>=3){
    const {data,error}=await serverPusatClient.from('transactions').select('id,data').limit(5000);
    if(error)throw error;
    addRows(data||[]);
  }
  if(pusatArchiveClientForKas&&start){
    try{
      const archRes=await pusatArchiveClientForKas.fetchRecords('transactions',{dateFrom:start,dateTo:end||start,lockedOnly:true});
      if(Array.isArray(archRes?.rows)&&archRes.rows.length){
        archRes.rows.forEach(r=>{
          const body=(r&&r.data&&typeof r.data==='object')?r.data:r;
          const rid=String(r?.id||body?.id||'');
          if(rid&&!merged[rid])merged[rid]={id:rid,_docId:rid,...body};
        });
      }
    }catch(_){}
  }
  const rows=Object.values(merged);
  return normalizeFirebaseRows(rows).filter(t=>t.dateKey>=start&&t.dateKey<=end);
}
function sumFirebaseRows(rows){return normalizeFirebaseRows(rows||[]).reduce((a,b)=>a+Number(b.amount||0),0)}

const DIGITAL_TXS_CACHE_KEY='rocky_kas_digital_txs_cache_v1';
let serverPusatDigitalTxs=[];
function restoreDigitalTxsCache(){
  try{
    const cached=JSON.parse(localStorage.getItem(DIGITAL_TXS_CACHE_KEY)||'null');
    if(Array.isArray(cached))serverPusatDigitalTxs=cached;
  }catch(e){}
}
function normalizeDigitalServerTx(t={},ppobByRef=null){
  const amt=Number(t.amount||0);
  const key=String(t.ref_id||t.id||'');
  const matched=(ppobByRef&&key)?(ppobByRef.get(key)||null):null;
  const modal=Number(t.price_modal??matched?.price_modal??0);
  const explicitProfit=Number(t.profit??matched?.profit??0);
  const profit=explicitProfit!==0?explicitProfit:(modal>0&&amt>0?Math.max(0,amt-modal):0);
  return {
    id:key,
    date:String(t.dateKey||getFirebaseRecordDateKey(t)||'').slice(0,10),
    amount:amt,
    modal,
    profit
  };
}
async function loadServerPusatDigitalTxs(){
  if(!serverPusatClient)return serverPusatDigitalTxs;
  try{
    const [txRes,ppobRes,archBundle]=await Promise.all([
      serverPusatClient
        .from('transactions')
        .select('id,data')
        .or('data->>isPpob.eq.true,data->>isZidstore.eq.true,data->>type.eq.ppob,data->>type.eq.zidstore,data->>provider.eq.zidstore,data->>category.eq.ppob,data->>source.eq.ppob_transaction,data->>source.eq.zidstore_transaction')
        .limit(2000),
      serverPusatClient
        .from('ppob_transactions')
        .select('id,ref_id,price_modal,profit,date_key,status,payment_status')
        .limit(1000),
      pusatArchiveClientForKas
        ? pusatArchiveClientForKas.fetchArchiveBundle({lockedOnly:true,tables:['transactions','ppob_transactions']}).catch(()=>null)
        : Promise.resolve(null)
    ]);
    if(txRes.error)throw txRes.error;
    const ppobByRef=new Map();
    const archPpob=Array.isArray(archBundle?.tables?.ppob_transactions)?archBundle.tables.ppob_transactions:[];
    archPpob.forEach(p=>{
      if(p?.ref_id)ppobByRef.set(String(p.ref_id),p);
      if(p?.id)ppobByRef.set(String(p.id),p);
    });
    if(!ppobRes.error&&Array.isArray(ppobRes.data)){
      ppobRes.data.forEach(p=>{
        if(p?.ref_id)ppobByRef.set(String(p.ref_id),p);
        if(p?.id)ppobByRef.set(String(p.id),p);
      });
    }
    const archTxRaw=(Array.isArray(archBundle?.tables?.transactions)?archBundle.tables.transactions:[])
      .map(r=>({id:r.id,_docId:r.id,...((r&&r.data&&typeof r.data==='object')?r.data:r)}))
      .filter(isDigitalServerTx);
    const liveTxRaw=(txRes.data||[])
      .map(r=>({id:r.id,_docId:r.id,...((r&&r.data&&typeof r.data==='object')?r.data:{})}))
      .filter(isDigitalServerTx);
    const mergedRaw=window.SamsungArchive
      ? window.SamsungArchive.mergeRows(archTxRaw,liveTxRaw,'id')
      : liveTxRaw;
    const normalized=normalizeFirebaseRows(mergedRaw)
      .map(t=>normalizeDigitalServerTx(t,ppobByRef))
      .filter(t=>t.date&&t.amount>0);
    serverPusatDigitalTxs=normalized;
    try{localStorage.setItem(DIGITAL_TXS_CACHE_KEY,JSON.stringify(normalized));}catch(e){}
  }catch(e){
    console.warn('Gagal muat rincian PPOB Server Pusat:',e?.message||e);
  }
  return serverPusatDigitalTxs;
}
function mergeTodayDigitalTxsForDate(date,rows=[]){
  const d=String(date||'').slice(0,10);
  if(!d)return;
  const fromToday=normalizeFirebaseRows(rows).filter(t=>t.dateKey===d&&isDigitalServerTx(t)).map(t=>normalizeDigitalServerTx(t,null)).filter(t=>t.amount>0);
  const existing=(serverPusatDigitalTxs||[]).filter(tx=>tx.date!==d);
  serverPusatDigitalTxs=[...existing,...fromToday];
  try{localStorage.setItem(DIGITAL_TXS_CACHE_KEY,JSON.stringify(serverPusatDigitalTxs));}catch(e){}
}
function computeEstimatedGrossProfit(totalIncome,datePred=null){
  const total=Number(totalIncome||0);
  if(total<=0)return {regularOmzet:0,digitalOmzet:0,digitalProfit:0,regularProfit20:0,totalProfit:0};
  let digitalOmzet=0,digitalProfit=0;
  (serverPusatDigitalTxs||[]).forEach(tx=>{
    const d=String(tx.date||'').slice(0,10);
    if(!d||(typeof datePred==='function'&&!datePred(d)))return;
    digitalOmzet+=Number(tx.amount||0);
    digitalProfit+=Number(tx.profit||0);
  });
  const safeDigitalOmzet=Math.min(total,digitalOmzet);
  const ratio=digitalOmzet>0?(safeDigitalOmzet/digitalOmzet):0;
  const scaledDigitalProfit=safeDigitalOmzet>0?Math.round(digitalProfit*ratio):0;
  const regularOmzet=Math.max(0,total-safeDigitalOmzet);
  const regularProfit20=Math.round(regularOmzet*.2);
  const totalProfit=regularProfit20+(scaledDigitalProfit>0?scaledDigitalProfit:0);
  return {
    regularOmzet,
    digitalOmzet:safeDigitalOmzet,
    digitalProfit:scaledDigitalProfit>0?scaledDigitalProfit:0,
    regularProfit20,
    totalProfit
  };
}

function serverUsernameKey(value){
  return String(value||'').trim().toLowerCase().replace(/\s+/g,'_').replace(/[^a-z0-9_.-]/g,'');
}
function serverRecordUsername(row={}){
  return serverUsernameKey(row.username||row.user||row.targetUsername||row.staffUsername||row.staff||row.createdBy||row.id||'');
}
function serverRoleKey(value){return serverUsernameKey(value)}
function isServerDailyUser(row={}){
  const role=serverRoleKey(row.role||row.userRole||row.actualRole||'');
  const group=serverRoleKey(row.bonusGroup||row.group||'');
  return isTruthyServerFlag(row.isDaily)||
    isTruthyServerFlag(row.actualDaily)||
    isTruthyServerFlag(row.dailyMode)||
    role==='harian'||role==='daily'||role==='karyawan_harian'||group==='harian';
}
function isActiveServerUser(row={}){
  if(!row||isFirebaseRecordDeleted(row)||isTrialServerRecord(row))return false;
  if(row.active===false||String(row.active||'').toLowerCase()==='false')return false;
  if(row.disabled===true||String(row.disabled||'').toLowerCase()==='true')return false;
  return true;
}
function normalizeServerPusatJsonRows(rows=[]){
  return (rows||[]).map(row=>({id:row?.id,...((row&&row.data&&typeof row.data==='object')?row.data:{})}));
}
async function fetchServerPusatJsonRows(table,{dateKey='',limit=2000}={}){
  if(!serverPusatClient)throw new Error('Server Pusat belum aktif');
  let req=serverPusatClient.from(table).select('id,data');
  const d=String(dateKey||'').slice(0,10);
  if(d)req=req.eq('data->>dateKey',d);
  const {data,error}=await req.limit(Number(limit||2000));
  if(error)throw error;
  return normalizeServerPusatJsonRows(data||[]);
}
async function fetchServerPusatDateRows(table,dateKey,{limit=2000,fallbackLimit=5000}={}){
  const d=String(dateKey||getLocalDateString()).slice(0,10);
  let rows=[];
  try{
    rows=await fetchServerPusatJsonRows(table,{dateKey:d,limit});
  }catch(e){
    console.warn(`Filter ${table} tanggal ${d} gagal, pakai fallback:`,e?.message||e);
    rows=await fetchServerPusatJsonRows(table,{limit:fallbackLimit});
  }
  return rows.filter(row=>getFirebaseRecordDateKey(row)===d&&!isFirebaseRecordDeleted(row)&&!isTrialServerRecord(row));
}
function uniqueServerUsernames(values=[]){
  return Array.from(new Set((values||[]).map(serverUsernameKey).filter(Boolean))).sort();
}
async function resolveCashDrawerNotifyTargets(dateKey=getLocalDateString()){
  const d=String(dateKey||getLocalDateString()).slice(0,10);
  if(!serverPusatClient)throw new Error('Server Pusat belum aktif');
  const [users,attendanceRows,txRows]=await Promise.all([
    fetchServerPusatJsonRows('users',{limit:1500}).catch(e=>{console.warn('Data user Server Pusat gagal dibaca:',e?.message||e);return []}),
    fetchServerPusatDateRows('attendance',d,{limit:1500}).catch(e=>{console.warn('Data absen Server Pusat gagal dibaca:',e?.message||e);return []}),
    fetchFirebaseRowsByRange(d,d).catch(e=>{console.warn('Data transaksi Server Pusat gagal dibaca:',e?.message||e);return []})
  ]);
  const allUserByName=new Map();
  users.forEach(user=>{
    const username=serverRecordUsername(user);
    if(username)allUserByName.set(username,user);
  });
  const userByName=new Map();
  allUserByName.forEach((user,username)=>{
    if(isActiveServerUser(user))userByName.set(username,user);
  });
  const dailyUsers=new Set();
  userByName.forEach((user,username)=>{if(isServerDailyUser(user))dailyUsers.add(username)});

  const attendedUsers=uniqueServerUsernames(attendanceRows.map(serverRecordUsername));
  const txUsers=uniqueServerUsernames(txRows.map(serverRecordUsername));
  const isKnownInactive=username=>allUserByName.has(username)&&!userByName.has(username);
  const staffAttendedUsernames=attendedUsers.filter(username=>!isKnownInactive(username)&&!dailyUsers.has(username)&&!isServerDailyUser(userByName.get(username)||{}));
  const dailyTransactionUsernames=txUsers.filter(username=>{
    if(isKnownInactive(username))return false;
    const user=userByName.get(username)||{};
    const txSample=txRows.find(row=>serverRecordUsername(row)===username)||{};
    return dailyUsers.has(username)||isServerDailyUser(user)||isServerDailyUser(txSample);
  });
  const usernames=uniqueServerUsernames([...staffAttendedUsernames,...dailyTransactionUsernames]);
  return {
    dateKey:d,
    rule:'staff_sudah_absen_dan_harian_ada_transaksi',
    usernames,
    staffAttendedUsernames:uniqueServerUsernames(staffAttendedUsernames),
    dailyTransactionUsernames:uniqueServerUsernames(dailyTransactionUsernames),
    userCount:userByName.size,
    attendanceCount:attendanceRows.length,
    transactionCount:txRows.length,
    attendedUserCount:attendedUsers.length,
    transactionUserCount:txUsers.length
  };
}
function cashDrawerNotifySkipText(result={}){
  if(result.reason==='target_lookup_failed')return 'gagal cek penerima notif';
  if(result.reason==='cash_drawer_no_target_usernames'||result.reason==='no_eligible_cash_drawer_targets')return 'tidak ada staf yang sudah absen atau harian yang transaksi hari ini';
  return result.message||'tidak ada penerima notif';
}

// === AUTO CASH OUT QRIS DARI SERVER PUSAT KASIR ===
// Transaksi kasir yang metode pembayarannya QRIS / Transfer tetap dihitung sebagai omset,
// lalu otomatis dibuat sebagai Cash Out QRIS supaya Cash Fisik berkurang tanpa input manual.
function getFirebaseDocKeyForAutoCashOut(t={}){
  return String(t._docId||t.clientId||t.id||t.docId||t.doc_id||[
    t.dateKey||getFirebaseRecordDateKey(t),
    t.user||t.username||t.name||'',
    t.note||t.description||'',
    t.amount||0,
    t.createdAtMs||t.timestamp||''
  ].join('|')).trim();
}
function isFirebaseQrisPayment(t={}){
  const ch=String(t.paymentChannel||t.payment_channel||'').toLowerCase();
  if(ch==='edc'||ch==='qris_barcode')return true;
  if(t.qrisOrderId||t.qris_order_id)return true;
  const raw=String(t.paymentMethod||t.payment_method||t.paymentLabel||t.payment_label||t.paymentType||t.payment_type||t.metodePembayaran||t.metode_pembayaran||'').toLowerCase();
  if(!raw)return false;
  if(/cash|tunai/.test(raw)&&!/qris|qr\s*is|transfer|bank|edc/.test(raw))return false;
  return /qris|qr\s*is|transfer|bank|edc/.test(raw);
}
function autoQrisHash(s){
  let h=2166136261;
  s=String(s||'');
  for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}
  return Math.abs(h>>>0)%1000000;
}
function getAutoQrisCashOutId(t={}){
  const dateDigits=String(t.dateKey||getFirebaseRecordDateKey(t)||getLocalDateString()).replace(/\D/g,'').slice(0,8)||'19700101';
  const hash=String(autoQrisHash(getFirebaseDocKeyForAutoCashOut(t))).padStart(6,'0');
  return Number(dateDigits+'88'+hash);
}
function getAutoQrisCashOutMarker(t={}){
  return `[AUTO-QRIS:${String(autoQrisHash(getFirebaseDocKeyForAutoCashOut(t))).padStart(6,'0')}]`;
}
function buildAutoQrisCashOutDesc(t={}){
  const note=String(t.note||t.description||t.keterangan||'Transaksi QRIS').trim()||'Transaksi QRIS';
  const staff=String(t.name||t.user||t.username||t.kasir||t.createdBy||'').trim();
  const staffText=staff?` · ${staff}`:'';
  return `${CASHOUT_PREFIX}qris] ${getAutoQrisCashOutMarker(t)} QRIS otomatis kasir - ${note}${staffText}`;
}
function isAutoQrisCashOut(t={}){
  const desc=String(t.description||'');
  return isCashOut(t)&&getCashOutType(t)==='qris'&&(desc.includes('[AUTO-QRIS:')||/QRIS\s+otomatis\s+kasir/i.test(desc));
}
function getAutoQrisSyncDates(rows=[],opts={}){
  const dates=new Set();
  const add=d=>{d=String(d||'').slice(0,10);if(/^\d{4}-\d{2}-\d{2}$/.test(d))dates.add(d)};
  add(opts.date||opts.dateKey||opts.firebaseUploadDate);
  if(Array.isArray(opts.dates))opts.dates.forEach(add);
  (rows||[]).forEach(t=>add(t&&((t.dateKey)||getFirebaseRecordDateKey(t))));
  return Array.from(dates);
}
async function deleteStaleAutoQrisCashOut(validIds,dates,opts={}){
  if(!supabaseClient||!dates||!dates.length)return false;
  const dateSet=new Set(dates.map(String));
  const stale=(transactions||[]).filter(t=>isAutoQrisCashOut(t)&&dateSet.has(String(t.date||''))&&!validIds.has(Number(t.id)));
  if(!stale.length)return false;
  for(const t of stale){
    const {error}=await supabaseClient.from('transactions').delete().eq('owner_id',OWNER_ID).eq('id',Number(t.id));
    if(error)throw error;
  }
  if(!opts.quiet)showToast(`${stale.length} QRIS otomatis dihapus karena transaksi staff sudah dihapus`);
  return true;
}
async function syncFirebaseQrisCashOut(rows,opts={}){
  if(!supabaseClient||!Array.isArray(rows))return false;
  const candidates=[];
  const seen=new Set();
  (rows||[]).forEach(t=>{
    if(!isValidServerPusatTx(t)||!isFirebaseQrisPayment(t))return;
    const amount=Number(t.amount||0);
    const date=t.dateKey||getFirebaseRecordDateKey(t);
    if(!date||!amount||amount<=0)return;
    const id=getAutoQrisCashOutId(t);
    if(seen.has(id))return;
    seen.add(id);
    candidates.push({id,owner_id:OWNER_ID,date,description:buildAutoQrisCashOutDesc(t),amount,type:'expense'});
  });
  const validIds=new Set(candidates.map(r=>Number(r.id)));
  const syncDates=getAutoQrisSyncDates(rows,opts);
  const existing=new Map((transactions||[]).map(t=>[Number(t.id),t]));
  const rowsToUpsert=candidates.filter(r=>{
    const old=existing.get(Number(r.id));
    return !(old&&String(old.date||'')===String(r.date)&&String(old.description||'')===String(r.description)&&Number(old.amount||0)===Number(r.amount)&&String(old.type||'')===String(r.type));
  });
  try{
    const staleChanged=await deleteStaleAutoQrisCashOut(validIds,syncDates,opts);
    if(rowsToUpsert.length){
      const {error}=await supabaseClient.from('transactions').upsert(rowsToUpsert,{onConflict:'id'});
      if(error)throw error;
      if(!opts.quiet)showToast(`${rowsToUpsert.length} QRIS otomatis masuk Pengurangan Cash`);
    }
    return staleChanged||rowsToUpsert.length>0;
  }catch(e){
    console.warn('Auto Cash Out QRIS gagal:',e);
    if(!opts.quiet)showToast('Auto QRIS gagal: '+(e.message||e));
    return false;
  }
}

async function syncFirebaseStaffBonus(date){
  if(!serverPusatClient||!date)return false;
  try{
    const monthKey=date.slice(0,7);
    const [txRes, manualRes, closingRes] = await Promise.all([
      serverPusatClient.from('transactions').select('data').eq('data->>monthKey',monthKey),
      serverPusatClient.from('manualBonuses').select('data').eq('data->>monthKey',monthKey),
      serverPusatClient.from('closings').select('data').like('data->>dateKey',`${monthKey}-%`)
    ]);
    
    let total=0;
    const userStats={};
    const getU=(n)=>{
      const name=String(n||'Staff').toLowerCase().trim();
      if(!userStats[name])userStats[name]={earned:0,withdrawn:0,name:n||'Staff'};
      return userStats[name];
    };
    (txRes.data||[]).forEach(r=>{
      const t=r.data||{};
      if(!isValidServerPusatTx(t))return;
      const group=String(t.bonusGroup||'').toLowerCase();
      const role=String(t.userRole||t.role||'').toLowerCase();
      if(group==='harian'||role==='harian')return;
      const rate=Number(t.bonusRate??t.transactionBonusRate??(t.bonusPercent?t.bonusPercent/100:0.015));
      const amt=Number(t.amount||0)*rate;
      total+=amt;
      getU(t.user||t.username).earned+=amt;
    });
    const memosToSave=[];
    let todayBonusWdSum = 0;
    const todayStr = getLocalDateString();
    (manualRes.data||[]).forEach(r=>{
      const t=r.data||{};
      if(isFirebaseRecordDeleted(t)||isTrialServerRecord(t))return;
      const type=String(t.type||t.bonusType||'').toLowerCase();
      const action=String(t.action||t.bonusAction||'').toLowerCase();
      const source=String(t.source||'').toLowerCase();
      if(type==='bonus_withdrawal'||action==='withdraw'||source==='bonus_withdrawal'||String(t.id).startsWith('bonuswd_')){
        const wAmount=Math.abs(Number(t.amount||0));
        if(wAmount>0){
          const wName=t.name||t.user||'Staff';
          const wDate=(t.dateKey||t.date||`${monthKey}-01`).slice(0,10);
          const memoId=Number(String(autoQrisHash(t.id||(wName+wDate))).padStart(6,'0')+'990002');
          memosToSave.push({id:memoId,date:wDate,name:wName,amount:wAmount});
          getU(wName).withdrawn+=wAmount;
          if(wDate===todayStr && (t.status==='approved'||t.status==='success'||(!t.status && t.source==='bonus_withdrawal'))){
            todayBonusWdSum += wAmount;
          }
        }
        return;
      }
      const group=String(t.bonusGroup||'').toLowerCase();
      const role=String(t.userRole||t.role||'').toLowerCase();
      if(group==='harian'||role==='harian')return;
      const amt=Number(t.amount||0);
      total+=amt;
      getU(t.user||t.username||t.name).earned+=amt;
    });
    if(monthKey===todayStr.slice(0,7)){
      window.__todayServerPusatBonusWd = todayBonusWdSum;
    }
    (closingRes.data||[]).forEach(r=>{
      const c=r.data||{};
      if(isFirebaseRecordDeleted(c)||c.closed!==true||c.canceled===true)return;
      const tBonus=Number(c.totalBonus||0);
      total+=tBonus;
      const byUser=c.bonusByUser||c.bonusPerUser||{};
      if(Object.keys(byUser).length>0){
        Object.keys(byUser).forEach(k=>getU(k).earned+=Number(byUser[k]||0));
      }else if(c.user){
        getU(c.user).earned+=tBonus;
      }
    });

    let catId=0;
    const cat=(expenseCategories||[]).find(c=>String(c.name).toLowerCase()==='gaji & bonus');
    if(cat)catId=cat.id;
    else return false;

    const monthDigits=monthKey.replace(/\D/g,'')||'197001';
    const id=Number(monthDigits+'990001');
    const desc=`[AUTO-BONUS-STAFF:${monthKey}] Total Gaji & Bonus Staff`;
    const amount=Math.max(0,Math.round(total));
    const txDate=`${monthKey}-01`; 

    // Hitung Piutang (Minus)
    let totalHutang=0;
    const hutangUsers=[];
    Object.values(userStats).forEach(u=>{
      const hutang=u.withdrawn-u.earned;
      if(hutang>0){
        totalHutang+=hutang;
        hutangUsers.push(`${u.name} ${formatRupiah(hutang)}`);
      }
    });
    const hutangId=Number(monthDigits+'990003');
    const hutangDesc=`[AUTO-HUTANG-STAFF:${monthKey}] Piutang Kasbon: ${hutangUsers.join(' | ')}`;
    const hutangAmount=Math.max(0,Math.round(totalHutang));

    // Clean up any old daily auto-bonus entries we created previously
    const toDelete=(transactions||[]).filter(t=>String(t.description).startsWith('[AUTO-BONUS-STAFF:')&&Number(t.id)!==id);
    if(toDelete.length){
      for(const d of toDelete){
        await supabaseClient.from('transactions').delete().eq('owner_id',OWNER_ID).eq('id',d.id);
      }
    }
    const hutangToDelete=(transactions||[]).filter(t=>String(t.description).startsWith('[AUTO-HUTANG-STAFF:')&&Number(t.id)!==hutangId&&t.date.startsWith(monthKey));
    if(hutangToDelete.length){
      for(const d of hutangToDelete){
        await supabaseClient.from('transactions').delete().eq('owner_id',OWNER_ID).eq('id',d.id);
      }
    }

    const existing=(transactions||[]).find(t=>Number(t.id)===id);
    let mainChanged=false;
    if(amount>0){
      if(!existing||Number(existing.amount)!==amount||existing.description!==desc||Number(existing.category_id)!==catId){
        const payload={id,owner_id:OWNER_ID,date:txDate,description:desc,amount,type:'expense',category_id:catId,category_name:'Gaji & Bonus'};
        await supabaseClient.from('transactions').upsert(payload,{onConflict:'id'});
        mainChanged=true;
      }
    }else if(existing){
      await supabaseClient.from('transactions').delete().eq('owner_id',OWNER_ID).eq('id',id);
      mainChanged=true;
    }

    const exHutang=(transactions||[]).find(t=>Number(t.id)===hutangId);
    let hutangChanged=false;
    if(hutangAmount>0){
      if(!exHutang||Number(exHutang.amount)!==hutangAmount||exHutang.description!==hutangDesc||Number(exHutang.category_id)!==catId){
        const payload={id:hutangId,owner_id:OWNER_ID,date:txDate,description:hutangDesc,amount:hutangAmount,type:'expense',category_id:catId,category_name:'Gaji & Bonus'};
        await supabaseClient.from('transactions').upsert(payload,{onConflict:'id'});
        hutangChanged=true;
      }
    }else if(exHutang){
      await supabaseClient.from('transactions').delete().eq('owner_id',OWNER_ID).eq('id',hutangId);
      hutangChanged=true;
    }

    let memoChanged=false;
    const currentMemos=(transactions||[]).filter(t=>{
      const d=String(t.description);
      return (d.startsWith('[MEMO] Kasbon')||(d.startsWith('Memo ')&&d.includes('ambil bonus')))&&t.date.startsWith(monthKey);
    });
    for(const m of memosToSave){
      const mDesc=`Memo ${m.name} ambil bonus ${formatRupiah(m.amount)}`;
      const ex=currentMemos.find(tx=>Number(tx.id)===m.id);
      if(!ex||ex.description!==mDesc||Number(ex.category_id)!==catId||Number(ex.amount)!==0){
        const payload={id:m.id,owner_id:OWNER_ID,date:m.date,description:mDesc,amount:0,type:'expense',category_id:catId,category_name:'Gaji & Bonus'};
        await supabaseClient.from('transactions').upsert(payload,{onConflict:'id'});
        memoChanged=true;
      }
    }
    // Delete old memos in this month that are no longer valid
    for(const ex of currentMemos){
      if(!memosToSave.find(m=>m.id===Number(ex.id))){
        await supabaseClient.from('transactions').delete().eq('owner_id',OWNER_ID).eq('id',ex.id);
        memoChanged=true;
      }
    }

    return mainChanged || hutangChanged || memoChanged || toDelete.length>0 || hutangToDelete.length>0;
  }catch(e){
    console.warn('syncFirebaseStaffBonus err:',e);
    return false;
  }
}
async function refreshFirebaseRowsOnce(date,mode='selected',opts={}){
  // Baca ulang pakai range supaya data index lama/baru tetap kebaca walau field tanggal berbeda.
  if(!firebaseDb||!date)return;
  try{
    const rows=await fetchFirebaseRowsByRange(date,date);
    const qrisChanged=await syncFirebaseQrisCashOut(rows,{quiet:true,date});
    const bonusChanged=await syncFirebaseStaffBonus(date);
    if(qrisChanged||bonusChanged)await loadTransactions();
    if(mode==='today'){
      todayFirebaseIncomeRows=rows.filter(t=>t.dateKey===date);
      todayFirebaseIncomeTotal=sumFirebaseRows(todayFirebaseIncomeRows);
      mergeTodayDigitalTxsForDate(date,todayFirebaseIncomeRows);
      const uploadedTodayNow=getUploadedFirebaseTransaction(date);
      if(isLastDayOfMonth(date)&&todayFirebaseIncomeTotal>0&&(!uploadedTodayNow||Number(uploadedTodayNow.amount||0)!==todayFirebaseIncomeTotal)){
        await uploadFirebaseIncomeForDate(date,todayFirebaseIncomeTotal,true);
      }
      if(!opts.skipRender){
        if(typeof renderAllKasViews==='function')renderAllKasViews();
        else{
          renderTodayFirebaseIncomeHome();
          renderZakatSection();
          renderEmergencyFundSection();
          renderSalaryFundSection();
          renderProfitSummary();
          renderCashFisik();
          render();
        }
      }
    }else{
      firebaseIncomeRows=rows.filter(t=>t.dateKey===date);
      firebaseIncomeTotal=sumFirebaseRows(firebaseIncomeRows);
      const uploadedSelNow=getUploadedFirebaseTransaction(date);
      if(isLastDayOfMonth(date)&&firebaseIncomeTotal>0&&(!uploadedSelNow||Number(uploadedSelNow.amount||0)!==firebaseIncomeTotal)){
        await uploadFirebaseIncomeForDate(date,firebaseIncomeTotal,true);
      }
      if(!opts.skipRender)renderFirebaseUploadCard();
    }
  }catch(e){console.warn('Refresh Server Pusat range gagal:',e.message||e)}
}
$('inputDate').value=getLocalDateString();$('filterStartDate').value=getLocalDateString();$('filterEndDate').value=getLocalDateString();if($('filterStartDateHistory'))$('filterStartDateHistory').value=getLocalDateString();if($('filterEndDateHistory'))$('filterEndDateHistory').value=getLocalDateString();if($('reportStartDate'))$('reportStartDate').value=getLocalDateString();if($('reportEndDate'))$('reportEndDate').value=getLocalDateString();firebaseUploadDate=getLocalDateString();setTimeout(()=>{if($('firebaseUploadDate'))$('firebaseUploadDate').value=firebaseUploadDate;setPendingThisMonth(false);updateMonthValidityIdle()},0);
let kasPinChecking=false;
function openPasswordModal(cb,promptText='Masukkan PIN untuk hapus transaksi'){pendingAction=cb;const p=$('passwordModalPrompt');if(p)p.textContent=promptText;$('passwordModal').classList.remove('hidden');$('confirmPasswordInput').value='';setTimeout(()=>$('confirmPasswordInput').focus(),80)}
function closePasswordModal(){$('passwordModal').classList.add('hidden');pendingAction=null}
$('confirmPasswordInput').addEventListener('input',()=>{$('confirmPasswordInput').value=$('confirmPasswordInput').value.replace(/\D/g,'')});
$('confirmPasswordInput').addEventListener('keydown',(e)=>{if(e.key==='Enter')$('btnConfirmAction').click()});
$('btnConfirmAction').addEventListener('click',async()=>{
  if(kasPinChecking)return;
  const pin=String($('confirmPasswordInput').value||'').trim();
  if(!pin){showToast('Masukkan PIN terlebih dahulu');return;}
  const btn=$('btnConfirmAction');
  const prevText=btn?btn.textContent:'Lanjut';
  kasPinChecking=true;
  if(btn){btn.disabled=true;btn.textContent='Memeriksa...';}
  try{
    const res=await fetch(ROCKY_KAS_VERIFY_PIN_URL,{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({pin})
    });
    const data=await res.json().catch(()=>null);
    if(res.ok&&data?.ok&&data?.sessionToken){
      persistKasSessionToken(data.sessionToken);
      const a=pendingAction;
      closePasswordModal();
      if(a)a();
    }else{
      showToast(data?.error||'PIN salah',3500);
      $('confirmPasswordInput').value='';
      setTimeout(()=>$('confirmPasswordInput').focus(),80);
    }
  }catch(err){
    showToast('Gagal verifikasi PIN ke server: '+(err?.message||err),4000);
  }finally{
    kasPinChecking=false;
    if(btn){btn.disabled=false;btn.textContent=prevText;}
  }
});
async function addTransaction(){
  try{
    const dateVal=$('inputDate').value,type=$('type').value;
    let desc=$('description').value.trim();
    const amount=getActualAmount($('amount').value);
    const rawFs=(type==='expense'||type==='stock_purchase')?String($('expenseFundingSource')?.value||'main'):'main';
    const fundingSource=type==='stock_purchase'
      ?(rawFs==='laci'?'laci':'main')
      :((rawFs==='emergency_fund'||rawFs==='laci')?rawFs:'main');
    let categoryPayload={};
    if(type==='income'&&!desc)desc='Omset';
    if(type==='saldo_awal'){
      if(!dateVal||amount<=0){showToast('Nominal tidak valid');return}
      if(!openingBalanceTableReady){await loadOpeningBalances().catch(()=>{});}
      if(!openingBalanceTableReady){
        showToast('Tabel opening_balances belum ada di Supabase. Jalankan file SQL supabase_opening_balances.sql dulu.',6500);
        return;
      }
      const cleanDesc=String(desc||'').replace(/^\[SALDO_AWAL\]\s*/i,'').trim()||SALDO_AWAL_CATEGORY_NAME;
      await insertOpeningBalanceEntry({id:Date.now(),date:dateVal,amount,description:cleanDesc});
      await loadOpeningBalances().catch(()=>{});
      render();renderCashFisik();
      $('description').value='';$('amount').value='';$('liveAmountPreview').innerText='';$('inputDate').value=getLocalDateString();
      if($('expenseFundingSource'))$('expenseFundingSource').value='main';
      const adv=$('transactionAdvanced');if(adv)adv.open=false;
      renderCategorySelects();closeTransactionModal();
      showToast(`Saldo Awal bulan lalu tersimpan (${formatRupiah(amount)}) di opening_balances (Kebal Reset Bulanan).`);
      return;
    }
    if(type==='stock_purchase'){
      if(!dateVal||amount<=0){showToast('Nominal tidak valid');return}
      const cleanDesc=stripExpenseSourcePrefixes(desc)||STOCK_PURCHASE_CATEGORY_NAME;
      const finalDesc=fundingSource==='laci'
        ?`${STOCK_PURCHASE_PREFIX}${LACI_FUNDED_PREFIX}${cleanDesc}`
        :`${STOCK_PURCHASE_PREFIX}${cleanDesc}`;
      await saveTransaction({id:Date.now(),date:dateVal,description:finalDesc,amount,type:'expense',category_id:null,category_name:STOCK_PURCHASE_CATEGORY_NAME});
      await loadTransactions();
      render();renderCashFisik();
      $('description').value='';$('amount').value='';$('liveAmountPreview').innerText='';$('inputDate').value=getLocalDateString();
      if($('expenseFundingSource'))$('expenseFundingSource').value='main';
      const adv=$('transactionAdvanced');if(adv)adv.open=false;
      renderCategorySelects();closeTransactionModal();
      showToast(fundingSource==='laci'
        ?`Belanja Barang Toko dari Cash Laci tersimpan (${formatRupiah(amount)}). Saldo Bersih & Cash Fisik berkurang, tidak masuk Pengeluaran.`
        :`Belanja Barang Toko tersimpan (${formatRupiah(amount)}). Saldo Bersih berkurang, tidak masuk Pengeluaran.`);
      return;
    }
    if(type==='expense'){
      const catId=$('expenseCategorySelect')?$('expenseCategorySelect').value:'';
      let cat=getCategoryById(catId)||getDefaultExpenseCategory()||expenseCategories[0];
      if(!cat){showToast('Kategori pengeluaran belum siap');return}
      if(!desc)desc=cat.name||'Pengeluaran';
      categoryPayload={category_id:Number(cat.id),category_name:cat.name};
    }
    if(!dateVal||amount<=0){showToast('Nominal tidak valid');return}
    if(type==='expense'&&(fundingSource==='main'||fundingSource==='laci')){
      const catNameLower=String(categoryPayload.category_name||'').trim().toLowerCase();
      if(catNameLower===ZAKAT_CATEGORY_NAME.toLowerCase()){
        showToast('Agar tidak double, gunakan tombol "Bayar" di kartu Zakat Mal (bisa cicil nominal bebas).',6000);
        return;
      }
      if(catNameLower===EMERGENCY_CATEGORY_NAME.toLowerCase()){
        showToast('Agar tidak double, gunakan tombol "Nabung" di kartu Dana Darurat (bisa cicil) atau "Riwayat / Pakai" untuk tambahan.',6500);
        return;
      }
      if(fundingSource==='laci'&&catNameLower===OPS_CATEGORY_NAME.toLowerCase()){
        showToast('Untuk Operasional Toko potong laci, pakai tombol "+ Ops" di kartu Cash Fisik Hari Ini atau aplikasi Staff. Di form + ini pilih "Kas / Operasional" (tidak potong laci).',6500);
        return;
      }
    }
    if(fundingSource==='emergency_fund'){
      if(!emergencyFundTableReady){await loadEmergencyFundHistory().catch(()=>{});}
      if(!emergencyFundTableReady){showToast('Tabel emergency_fund_entries belum ada di Supabase. Jalankan file SQL dulu.',6000);return;}
      const efBal=getEmergencyFundTotalSavedAll();
      if(amount>efBal){showToast(`Saldo Dana Darurat cuma ${formatRupiah(efBal)}, kurang untuk ${formatRupiah(amount)}`,5000);return;}
      const baseId=Date.now();
      const emId=baseId+1;
      const txId=baseId;
      let emInserted=false;
      try{
        await insertEmergencyFundEntry({
          id:emId,
          date:String(dateVal).slice(0,10),
          kind:'out',
          amount,
          month_key:String(dateVal).slice(0,7),
          cutoff_date:'',
          is_auto_target:false,
          target_type:'expense',
          description:desc,
          linked_tx_id:txId,
          linked_gold_id:null
        });
        emInserted=true;
        await saveTransaction({
          id:txId,
          date:dateVal,
          description:`${EMERGENCY_FUNDED_PREFIX}[EF:${emId}] ${desc}`,
          amount,
          type:'expense',
          ...categoryPayload
        });
      }catch(err){
        if(emInserted){try{await deleteEmergencyFundEntryById(emId);}catch(_){}}
        throw err;
      }
      await Promise.all([loadTransactions(),loadEmergencyFundHistory()]);
      render();renderCashFisik();
      $('description').value='';$('amount').value='';$('liveAmountPreview').innerText='';$('inputDate').value=getLocalDateString();
      if($('expenseFundingSource'))$('expenseFundingSource').value='main';
      const adv=$('transactionAdvanced');if(adv)adv.open=false;
      renderCategorySelects();closeTransactionModal();
      showToast(`Pengeluaran Dana Darurat tersimpan (${formatRupiah(amount)}). Tampil di Riwayat & Dana Darurat, TIDAK potong Kas/Laba.`);
      goPage('home');
      return;
    }
    let finalDesc=desc;
    if(type==='expense'&&fundingSource==='laci'){
      const cleanDesc=stripExpenseSourcePrefixes(desc)||(categoryPayload.category_name||'Pengeluaran');
      finalDesc=LACI_FUNDED_PREFIX+cleanDesc;
    }
    await saveTransaction({id:Date.now(),date:dateVal,description:finalDesc,amount,type,...categoryPayload});
    await loadTransactions();
    render();renderCashFisik();
    $('description').value='';$('amount').value='';$('liveAmountPreview').innerText='';$('inputDate').value=getLocalDateString();
    if($('expenseFundingSource'))$('expenseFundingSource').value='main';
    const adv=$('transactionAdvanced');if(adv)adv.open=false;
    renderCategorySelects();closeTransactionModal();
    const isOpsNonLaci=type==='expense'&&fundingSource==='main'&&String(categoryPayload.category_name||'').trim().toLowerCase()===OPS_CATEGORY_NAME.toLowerCase();
    showToast(fundingSource==='laci'?'Transaksi Cash Laci tersimpan':(isOpsNonLaci?'Operasional Toko tersimpan (Kas Pribadi · tidak potong laci)':'Transaksi tersimpan'));
    goPage('home');
  }catch(e){showToast('Gagal simpan: '+e.message)}
}
function onHistoryRangeChange(){resetHistoryPaging();$('filterStartDate').value=$('filterStartDateHistory').value;$('filterEndDate').value=$('filterEndDateHistory').value;render();}
function changeFilter(f){currentFilter=f;resetHistoryPaging();$('rangeSelector').classList.toggle('hidden',f!=='range');const rh=$('rangeSelectorHistory');if(rh)rh.classList.toggle('hidden',f!=='range');if(f==='range'){const s=$('filterStartDateHistory'),e=$('filterEndDateHistory');if(s&&!s.value)s.value=getLocalDateString();if(e&&!e.value)e.value=getLocalDateString();$('filterStartDate').value=s?s.value:getLocalDateString();$('filterEndDate').value=e?e.value:getLocalDateString();}updateFilterUI();render();updateMonthValidityIdle()}function updateFilterUI(){['today','month','range','all'].forEach(f=>{const el=$('filter-'+f);if(el)el.classList.toggle('active',f===currentFilter)})}
async function deleteEmergencyHistoryRowsForTransaction(t={}){
  if(!supabaseClient||!emergencyFundTableReady||!t||!t.id)return;
  const refId=extractMetaTagId(t.description,'REF')||extractMetaTagId(t.description,'EF');
  const matches=(emergencyFundHistory||[]).filter(r=>Number(r.linked_tx_id)===Number(t.id)||(refId&&Number(r.id)===refId));
  for(const row of matches){
    await deleteEmergencyFundEntryById(row.id).catch(()=>{});
  }
}
async function deleteTransaction(id){
  const t=transactions.find(x=>Number(x.id)===Number(id));
  if(t&&isZakatExpenseTx(t)){
    showToast('Zakat tidak bisa dihapus dari aplikasi. Jika benar-benar perlu, hapus langsung dari Supabase.');
    return;
  }
  if(t&&isProtectedServerPusatOmsetTx(t)){
    showToast('Omset Server Pusat Hari Ini tidak boleh dihapus.');
    return;
  }
  if(t&&isAutoQrisCashOut(t)){showToast('QRIS otomatis tidak bisa dihapus di sini. Hapus transaksi aslinya dari aplikasi staff.');return}
  if(t&&isCashDrawerAdjustmentTx(t)){showToast('Selisih Cash Fisik dibuat otomatis. Edit/hapus dari halaman Riwayat Cek Cash Fisik.');return}
  if(t&&isFirebaseUploaded(t)){showToast('Data SERVER LOCK. Gunakan tombol Sync di halaman Server Pusat, bukan hapus manual.');return}
  openPasswordModal(async()=>{
    try{
      if(t&&(isGoldPurchaseTx(t)||isGoldSellTx(t))&&goldTableReady){
        const gpId=extractMetaTagId(t.description,'GP');
        const goldRow=(goldPurchases||[]).find(r=>Number(r.linked_tx_id)===Number(t.id)||(gpId&&Number(r.id)===gpId));
        if(goldRow&&goldRow.entry_type!=='sell'){
          const s=getGoldSummary();
          if(roundGoldGram(s.totalBoughtGram-goldRow.gram)+0.00005<s.totalSoldGram){
            showToast('Tidak bisa hapus beli emas ini karena sebagian gram sudah tercatat terjual. Hapus transaksi Jual Emas dulu.',5500);
            return;
          }
        }
      }
      await deleteTransactionFromDB(id);
      if(t&&(isAutoEmergencyFundTx(t)||isEmergencyFundedTx(t)||isEmergencyFundTx(t))){
        await deleteEmergencyHistoryRowsForTransaction(t).catch(()=>{});
      }
      if(t&&(isGoldPurchaseTx(t)||isGoldSellTx(t))&&goldTableReady){
        const gpId=extractMetaTagId(t.description,'GP');
        const matches=(goldPurchases||[]).filter(r=>Number(r.linked_tx_id)===Number(t.id)||(gpId&&Number(r.id)===gpId));
        for(const gr of matches){
          if(gr.linked_emergency_id)await deleteEmergencyFundEntryById(gr.linked_emergency_id).catch(()=>{});
          await deleteGoldPurchaseEntryById(gr.id).catch(()=>{});
        }
      }
      
      // Auto-delete Piutang related data
      if(t) {
        const desc = String(t.description || '');
        if (desc.startsWith('[PIUTANG] ') || desc.startsWith('[PELUNASAN PIUTANG] ')) {
          let pName = desc.replace(/^\[PIUTANG\] /, '').replace(/^\[PELUNASAN PIUTANG\] /, '').split(' - ')[0].trim();
          await supabaseClient.from('receivables').delete().eq('owner_id', OWNER_ID).eq('name', pName);
          await loadReceivables();
        }
      }

      await Promise.all([loadTransactions(),loadEmergencyFundHistory(),loadGoldPurchases()]);
      validateAndCancelInvalidZakat();
      render();
      renderCashFisik();
      showToast(t&&(isAutoEmergencyFundTx(t)||isEmergencyFundedTx(t))?'Transaksi & mutasi Dana Darurat ikut disinkronkan':'Transaksi dihapus');
    }catch(e){showToast('Gagal hapus: '+e.message)}
  });
}
async function requestClearAll(){
  openPasswordModal(async()=>{
    if(confirm('Hapus semua data manual?\n\nData SERVER LOCK serta Hutang Uang & Buku Piutang yang BELUM LUNAS tetap dipertahankan (yang sudah LUNAS ikut dibersihkan).')){
      try{
        await clearManualTransactions();
        await saveZakatHistory([]);
        await loadTransactions();
        try{await loadReceivables();}catch(e){}
        render();
        showToast('Data manual dihapus. SERVER LOCK & hutang/piutang belum lunas tetap aman.');
      }catch(e){showToast('Gagal reset: '+e.message)}
    }
  });
}
async function requestResetPreviousMonths(){
  openPasswordModal(async()=>{
    const curMk=getLocalDateString().slice(0,7);
    const prevMk=window.SamsungArchive?window.SamsungArchive.previousMonthKey(curMk):'';
    const twoBackMk=window.SamsungArchive&&prevMk?window.SamsungArchive.previousMonthKey(prevMk):'';
    if(kasArchiveClient&&prevMk){
      try{
        showToast(`Mengecek kunci & jumlah arsip bulan lalu di Samsung...`,3000);
        await kasArchiveClient.assertSafeBeforeFullReset([twoBackMk,prevMk].filter(Boolean));
      }catch(gateErr){
        alert(gateErr?.message||`Arsip bulan ${prevMk} belum dikunci di Samsung!`);
        return;
      }
    }
    const ok1=confirm(
      `HAPUS DATA BULAN LALU SAJA (< ${curMk})\n\n` +
      `• Hanya transaksi, zakat, audit laci, dan target gaji bulan-bulan SEBELUM ${curMk} yang dihapus dari Supabase.\n` +
      `• Seluruh data bulan berjalan (${curMk}) di Supabase TETAP UTUH tidak disentuh!\n` +
      `• Data bulan lalu tetap tampil otomatis dari Arsip Samsung Note 20.\n\nLanjutkan?`
    );
    if(!ok1)return;
    try{
      await clearPreviousMonthsSupabaseData(curMk);
      await ensureKasArchiveLoaded(true);
      await Promise.all([loadTransactions(),loadZakatHistory(),loadCashDrawerAudits(),loadSalaryTargets()]);
      renderAllKasViews({forceReport:currentPage==='laporan'});
      showToast(`Data bulan sebelum ${curMk} dihapus dari Supabase. Bulan aktif & arsip Samsung tetap aman!`);
    }catch(e){
      showToast('Gagal hapus bulan lalu: '+(e?.message||e),5500);
    }
  });
}
async function requestFullReset(){
  openPasswordModal(async()=>{
    const curMk=getLocalDateString().slice(0,7);
    const prevMk=window.SamsungArchive
      ? window.SamsungArchive.previousMonthKey(curMk)
      : '';
    if(kasArchiveClient&&curMk){
      try{
        showToast(`Memeriksa kunci & jumlah arsip di Samsung...`,3000);
        await kasArchiveClient.assertSafeBeforeFullReset([prevMk, curMk]);
      }catch(gateErr){
        alert(gateErr?.message||`Arsip di Samsung belum dikunci & terverifikasi. Klik Tutup Buku & Kunci Bulan dulu sebelum Hapus Full!`);
        return;
      }
    }
    const totalTx=(transactions||[]).length;
    const totalCat=(expenseCategories||[]).length;
    const unpaidRec=(receivables||[]).filter(r=>r.status!=='paid').length;
    const paidRec=(receivables||[]).filter(r=>r.status==='paid').length;
    const activeDebt=getDebtSummary().active;
    const efBal=getEmergencyFundTotalSavedAll();
    const goldRemain=getGoldSummary().remainingGram;
    const autoDebitLabel=autoDebitSettings?.enabled ? ('Aktif (' + formatRupiah(autoDebitSettings.amount||0) + '/hari)') : 'Nonaktif';
    const ok1=confirm(
      'PERINGATAN HAPUS SEMUA DATA FULL!\n\n' +
      'Data yang AKAN DIHAPUS:\n' +
      '• Semua transaksi manual & Server Pusat sync/LOCK\n' +
      '• Semua pemasukan manual (manual_incomes)\n' +
      '• Semua cash out QRIS/Tabungan & operasional\n' +
      '• Semua riwayat zakat & audit cash fisik\n' +
      '• Semua target gaji (salary_targets)\n' +
      '• Hutang Uang & Buku Piutang yang sudah LUNAS' + (paidRec?` (${paidRec} piutang lunas)`:'') + '\n\n' +
      'DATA YANG AMAN (TIDAK DIHAPUS):\n' +
      '✓ Saldo Awal Bulan Lalu (' + getOpeningBalances().length + ' data · Total: ' + formatRupiah(getOpeningBalanceTotal(null)) + ')\n' +
      '✓ Dana Darurat (Saldo: ' + formatRupiah(efBal) + ')\n' +
      '✓ Tabungan Emas (Sisa: ' + formatGoldGram(goldRemain) + ')\n' +
      '✓ auto_debit_settings (Status: ' + autoDebitLabel + ')\n' +
      '✓ expense_categories (' + totalCat + ' Kategori Pengeluaran)\n' +
      '✓ Hutang Uang BELUM LUNAS (Sisa: ' + formatRupiah(activeDebt) + ')\n' +
      '✓ Buku Piutang BELUM LUNAS (' + unpaidRec + ' data)\n\n' +
      'Total transaksi yang akan dicek: ' + totalTx + ' data.\n\n' +
      'Lanjutkan?'
    );
    if(!ok1)return;
    const ok2=confirm('Konfirmasi terakhir: data yang dihapus tidak bisa dikembalikan dari aplikasi. Tetap hapus semua data?');
    if(!ok2)return;
    try{
      await clearFullSupabaseData();
      resetLocalAfterFullDelete();
      await loadTransactions();
      try{await loadCashDrawerAudits();}catch(e){}
      try{await loadZakatHistory();}catch(e){}
      try{await loadReceivables();}catch(e){}
      try{await loadEmergencyFundHistory();}catch(e){}
      try{await loadGoldPurchases();}catch(e){}
      try{await loadAutoDebitSettings();}catch(e){}
      try{await loadExpenseCategories();await ensureDefaultExpenseCategories();await loadExpenseCategories();}catch(e){}
      renderCategorySelects();
      render();
      renderFirebaseUploadCard();
      showToast('Data bulanan dihapus. Dana Darurat, Tabungan Emas, Hutang/Piutang aktif, Auto Debet, & Kategori tetap aman!');
    }catch(e){showToast('Gagal hapus full: '+e.message)}
  });
}
function formatRupiah(n){return new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',minimumFractionDigits:0,maximumFractionDigits:0}).format(Math.round(Number(n||0)))}function getActualAmount(raw){if(!raw||isNaN(raw))return 0;return parseFloat(raw)*1000}function handleSmartAmount(input){$('liveAmountPreview').innerText=input.value?formatRupiah(getActualAmount(input.value)):''}
function updateExpenseFundingHint(){
  const sel=$('expenseFundingSource'),hint=$('expenseFundingHint');
  if(!sel||!hint)return;
  const txType=$('type')?$('type').value:'expense';
  if(txType==='stock_purchase'){
    if(sel.value==='laci'){
      hint.style.color='#0f766e';
      hint.innerText='Belanja Barang Toko pakai Cash Laci: memotong Saldo Bersih & Cash Fisik Hari Ini. TIDAK masuk Pengeluaran & TIDAK potong Laba 20%.';
    }else{
      hint.style.color='#0f766e';
      hint.innerText='Belanja Barang Toko pakai Kas Penghasilan Toko: memotong Saldo Bersih (kas bersih). TIDAK masuk Pengeluaran & TIDAK potong Laba 20%.';
    }
    return;
  }
  const catEl=$('expenseCategorySelect');
  const cat=catEl?getCategoryById(catEl.value):null;
  const isOpsCat=!!(cat&&String(cat.name||'').trim().toLowerCase()===OPS_CATEGORY_NAME.toLowerCase());
  if(sel.value==='emergency_fund'){
    hint.style.color='var(--blue)';
    hint.innerText=`Saldo Dana Darurat: ${formatRupiah(getEmergencyFundTotalSavedAll())} · Muncul di Riwayat, TIDAK memotong Kas/Laba.`;
  }else if(sel.value==='laci'){
    if(isOpsCat){
      hint.style.color='var(--red)';
      hint.innerText='Untuk Operasional Toko potong laci, catat lewat "+ Ops" di Cash Fisik Hari Ini atau Staff. Di form + ini pilih "Kas / Operasional" (non-laci).';
    }else{
      hint.style.color='#6d28d9';
      hint.innerText='Pakai Cash Laci Toko · Masuk kategori pilihan, memotong Cash Fisik & Setoran Kasir, TIDAK masuk Ops Toko.';
    }
  }else{
    hint.style.color='var(--ink2)';
    hint.innerText=isOpsCat
      ?'Operasional Toko dari Kas Pribadi masuk kategori Operasional Toko & potong Saldo Bersih, TIDAK memotong Uang Laci / Setoran Kasir.'
      :'Memotong Kas Utama / Saldo Bersih & Laba periode (tidak memotong Laci Toko).';
  }
}
function updatePlaceholder(){
  const txType=$('type')?$('type').value:'expense';
  const isExpense=txType==='expense';
  const isStock=txType==='stock_purchase';
  const isSaldoAwal=txType==='saldo_awal';
  $('description').placeholder=isSaldoAwal?'Contoh: Sisa kas / modal bulan lalu':(isStock?'Contoh: Kulakan gamis / hijab / restock barang':(isExpense?'Contoh: Makan, listrik':'Omset (boleh kosong)'));
  const f=$('expenseCategoryField');if(f)f.classList.toggle('hidden',!isExpense);
  const ff=$('expenseFundingField');if(ff)ff.classList.toggle('hidden',!isExpense&&!isStock);
  const sf=$('saldoAwalInfoField');if(sf)sf.classList.toggle('hidden',!isSaldoAwal);
  const sel=$('expenseFundingSource');
  if(sel){
    const efOpt=sel.querySelector('option[value="emergency_fund"]');
    if(efOpt){efOpt.hidden=isStock;efOpt.disabled=isStock;}
    const mainOpt=sel.querySelector('option[value="main"]');
    const laciOpt=sel.querySelector('option[value="laci"]');
    if(mainOpt)mainOpt.textContent=isStock?'Sumber Dana: Kas Toko / Penghasilan (potong Saldo Bersih)':'Sumber Dana: Kas / Operasional';
    if(laciOpt)laciOpt.textContent=isStock?'Sumber Dana: Cash Laci Toko (potong Saldo Bersih & Cash Fisik)':'Sumber Dana: Cash Laci Toko';
    if(isStock&&sel.value==='emergency_fund')sel.value='main';
  }
  if(isExpense){renderCategorySelects();}
  if(isExpense||isStock){updateExpenseFundingHint();}
}
function getGrossIncomeForRange(mode,startDate,endDate){
  const today=getLocalDateString(), month=today.slice(0,7);
  if(mode==='today'){
    // Pendapatan Hari Ini = Server Pusat hari ini + pemasukan manual - pengeluaran Kas Utama - belanja barang toko
    const manualIncome=(transactions||[])
      .filter(t=>t.type==='income' && t.date===today && !isFirebaseUploaded(t))
      .reduce((sum,t)=>sum+Number(t.amount||0),0);
    const manualExpense=(transactions||[])
      .filter(t=>isBusinessExpense(t) && t.date===today)
      .reduce((sum,t)=>sum+Number(t.amount||0),0);
    const stockExpense=(transactions||[])
      .filter(t=>isStockPurchaseTx(t) && t.date===today)
      .reduce((sum,t)=>sum+Number(t.amount||0),0);
    const openingToday=getOpeningBalanceTotal(d=>d===today);
    return manualIncome + Number(todayFirebaseIncomeTotal||0) + openingToday - manualExpense - stockExpense;
  }
  const incomeRows=transactions.filter(t=>{
    if(t.type!=='income')return false;
    if(mode==='month')return String(t.date||'').startsWith(month);
    if(mode==='range')return t.date>=(startDate||'') && t.date<=(endDate||'');
    return true; // all
  });
  const expenseRows=transactions.filter(t=>{
    if(!isBusinessExpense(t))return false;
    if(mode==='month')return String(t.date||'').startsWith(month);
    if(mode==='range')return t.date>=(startDate||'') && t.date<=(endDate||'');
    return true; // all
  });
  const stockRows=transactions.filter(t=>{
    if(!isStockPurchaseTx(t))return false;
    if(mode==='month')return String(t.date||'').startsWith(month);
    if(mode==='range')return t.date>=(startDate||'') && t.date<=(endDate||'');
    return true; // all
  });
  const openingPred=mode==='month'
    ?(d=>String(d||'').startsWith(month))
    :(mode==='range'?(d=>d>=(startDate||'')&&d<=(endDate||'')):null);
  const respectArchiveDedupe=(mode==='all')||(mode==='range'&&(!startDate||startDate<`${month}-01`));
  const totalOpening=getOpeningBalanceTotal(openingPred,{respectArchiveDedupe});
  const totalIncome=incomeRows.reduce((sum,t)=>sum+Number(t.amount||0),0);
  const totalExpense=expenseRows.reduce((sum,t)=>sum+Number(t.amount||0),0);
  const totalStock=stockRows.reduce((sum,t)=>sum+Number(t.amount||0),0);
  return totalIncome + totalOpening - totalExpense - totalStock;
}
function updateNetSummary(){
  const s=$('filterStartDate')?$('filterStartDate').value:'', e=$('filterEndDate')?$('filterEndDate').value:'';
  const todayGross=getGrossIncomeForRange('today'), monthGross=getGrossIncomeForRange('month'), allGross=getGrossIncomeForRange('all');
  const rangeGross=getGrossIncomeForRange('range',s,e);
  if($('netTodaySummary')){$('netTodaySummary').innerText=formatRupiah(todayGross);$('netTodaySummary').className='num '+(todayGross>=0?'green':'red')}
  if($('netMonthSummary')){$('netMonthSummary').innerText=formatRupiah(monthGross);$('netMonthSummary').className='num '+(monthGross>=0?'blue':'red')}
  if($('netAllSummary')){$('netAllSummary').innerText=formatRupiah(allGross);$('netAllSummary').className='num '+(allGross>=0?'gold':'red')}
  // Kotak Custom: muncul hanya kalau filter range aktif
  const rangeBox=$('netRangeBox');
  if(rangeBox){
    if(currentFilter==='range'&&s&&e){
      rangeBox.style.display='';
      const lbl=$('netRangeLabel');if(lbl)lbl.innerText=`${s.slice(5)} s.d ${e.slice(5)}`;
      const val=$('netRangeSummary');if(val){val.innerText=formatRupiah(rangeGross);val.className='num '+(rangeGross>=0?'green':'red');}
    } else {
      rangeBox.style.display='none';
    }
  }
}
function getTodayManualTransactions(){
  const today=getLocalDateString();
  return (transactions||[]).filter(t=>t.date===today && !isFirebaseUploaded(t));
}
function getTodayFirebasePreviewTransaction(){
  const today=getLocalDateString();
  const total=Number(todayFirebaseIncomeTotal||0);
  if(!total || total<=0)return null;
  return {
    id:'firebase_today_preview',
    date:today,
    description:'[SERVERPUSAT:'+today+'] Omset Server Pusat Hari Ini',
    amount:total,
    type:'income',
    __firebasePreview:true
  };
}
function getFilteredTransactions(){
  const now=getLocalDateString(),s=$('filterStartDate').value,e=$('filterEndDate').value;
  if(currentFilter==='today'){
    const rows=getTodayManualTransactions();
    const fb=getTodayFirebasePreviewTransaction();
    return fb?[fb,...rows]:rows;
  }
  return transactions.filter(t=>currentFilter==='month'?t.date.startsWith(now.substring(0,7)):currentFilter==='range'?t.date>=s&&t.date<=e:true)
}
function getPeriodLabel(){const now=getLocalDateString();if(currentFilter==='today')return `Hari Ini (${now})`;if(currentFilter==='month')return `Bulan Ini`;if(currentFilter==='range')return `${$('filterStartDate').value} s.d ${$('filterEndDate').value}`;return 'Semua Riwayat'}
function generateWhatsAppReport(){const f=getFilteredTransactions();let ti=0,tsa=0,te=0,ts=0,inc=[],exp=[],stk=[];f.forEach(t=>{if(isSaldoAwalTx(t)){tsa+=t.amount;inc.push(`🏦 ${t.date} | ${cleanSaldoAwalDesc(t.description)} | +${formatRupiah(t.amount)}`)}else if(t.type==='income'){ti+=t.amount;inc.push(`📥 ${t.date} | ${t.description} | +${formatRupiah(t.amount)}`)}else if(isStockPurchaseTx(t)){ts+=t.amount;stk.push(`📦 ${t.date} | ${cleanStockPurchaseDesc(t.description)} | -${formatRupiah(t.amount)}`)}else if(isBusinessExpense(t)){te+=t.amount;const d=isLaciFundedTx(t)?cleanLaciFundedDesc(t.description):t.description;exp.push(`📤 ${t.date} | ${d} | -${formatRupiah(t.amount)}`)}});const labaTotal=getTotalProfit();const zakatDue=getCurrentZakatDue();let r=`📊 *LAPORAN alfajri*\nPeriode: ${getPeriodLabel()}\n\n💚 Pemasukan: ${formatRupiah(ti)}${tsa?`\n🏦 Saldo Awal (Bulan Lalu): ${formatRupiah(tsa)}`:''}\n❤️ Pengeluaran: ${formatRupiah(te)}\n🛍️ Belanja Barang Toko: ${formatRupiah(ts)}\n💙 Saldo: ${formatRupiah(ti+tsa-te-ts)}\n💜 Laba 20% final s.d H-1: ${formatRupiah(labaTotal)}\n🕌 Zakat wajib final: ${formatRupiah(zakatDue)}\n\n`;if(inc.length)r+=`*PEMASUKAN & SALDO AWAL*\n${inc.join('\n')}\n\n`;if(exp.length)r+=`*PENGELUARAN*\n${exp.join('\n')}\n\n`;if(stk.length)r+=`*BELANJA BARANG TOKO*\n${stk.join('\n')}\n\n`;return r+'_Dikirim dari alfajri Finance_'}
function sendWhatsAppReport(){if(!getFilteredTransactions().length){showToast('Tidak ada transaksi');return}const no=prompt('Nomor WhatsApp tujuan. Kosongkan untuk copy laporan.','');const report=generateWhatsAppReport();if(no&&no.trim()){let n=no.replace(/[^0-9]/g,'');if(n.startsWith('0'))n='62'+n.slice(1);if(!n.startsWith('62'))n='62'+n;window.open(`https://wa.me/${n}?text=${encodeURIComponent(report)}`,'_blank');showToast('Membuka WhatsApp')}else{navigator.clipboard.writeText(report).then(()=>showToast('Laporan disalin')).catch(()=>showToast('Gagal salin'))}}

function isFirebaseUploaded(t){const d=String(t?.description||'');return !!(t&&t.__firebasePreview) || d.startsWith('[FIREBASE:') || d.startsWith('[SERVERPUSAT:')}
function cleanFirebaseDesc(desc){return String(desc||'').replace(/^\[(?:FIREBASE|SERVERPUSAT):\d{4}-\d{2}-\d{2}\]\s*/,'')}
function getFirebaseUploadId(date){return Number(String(date||'').replace(/\D/g,'')+'777')}
function getUploadedFirebaseTransaction(date){const id=getFirebaseUploadId(date);return transactions.find(t=>Number(t.id)===id || String(t.description||'').startsWith(`[FIREBASE:${date}]`) || String(t.description||'').startsWith(`[SERVERPUSAT:${date}]`))}
// ============================================================
// AUTO DEBET HARIAN — meniru fitur auto debet ATM (Poket BCA dkk).
// Status aktif/nonaktif + nominal disimpan di Supabase (tabel auto_debit_settings)
// supaya ikut sinkron di semua device, sama seperti data lain.
// ATURAN PENTING: transaksi yang SUDAH tercatat tidak pernah diubah waktu nominal
// diganti. Nominal baru cuma berlaku buat hari ini & seterusnya.
// ============================================================
function isAutoDebitTx(t={}){
  const desc=String(t&&t.description||'');
  return !!(t&&t.type==='expense'&&desc.startsWith(AUTO_DEBIT_PREFIX));
}
function cleanAutoDebitDesc(desc){return String(desc||'').replace(/\[AUTODEBET:[^\]]+\]\s*/,'').trim()||'Auto Debet Harian'}
async function getAutoDebitExpenseCategory(){
  await loadExpenseCategories().catch(()=>{});
  let cat=getCategoryByName(AUTO_DEBIT_CATEGORY_NAME);
  if(!cat){
    await insertExpenseCategory(AUTO_DEBIT_CATEGORY_NAME,7);
    await loadExpenseCategories();
    cat=getCategoryByName(AUTO_DEBIT_CATEGORY_NAME);
  }
  return cat;
}
async function loadAutoDebitSettings(){
  if(!supabaseClient)return;
  try{
    const {data,error}=await supabaseClient.from('auto_debit_settings').select('*').eq('owner_id',OWNER_ID).maybeSingle();
    if(error)throw error;
    autoDebitSettings=data?{enabled:!!data.enabled,amount:Number(data.amount||0),last_run_date:data.last_run_date||null}:{enabled:false,amount:0,last_run_date:null};
  }catch(e){console.warn('Tabel auto_debit_settings belum siap (jalankan SQL dulu):',e);}
}
async function persistAutoDebitSettings(){
  if(!supabaseClient)return;
  const payload={owner_id:OWNER_ID,enabled:!!autoDebitSettings.enabled,amount:Math.round(Number(autoDebitSettings.amount||0)),last_run_date:autoDebitSettings.last_run_date,updated_at:new Date().toISOString()};
  const {error}=await supabaseClient.from('auto_debit_settings').upsert(payload,{onConflict:'owner_id'});
  if(error)throw error;
}
function nextDateStr(dateStr){
  const parts=String(dateStr).split('-').map(Number);
  const dt=new Date(Date.UTC(parts[0],(parts[1]||1)-1,parts[2]||1));
  dt.setUTCDate(dt.getUTCDate()+1);
  return dt.toISOString().slice(0,10);
}
async function insertAutoDebitForDate(dateStr,amount){
  const already=(transactions||[]).some(t=>isAutoDebitTx(t)&&t.date===dateStr);
  if(already||amount<=0)return;
  const cat=await getAutoDebitExpenseCategory();
  const tx={
    id:Date.now()+Math.floor(Math.random()*900)+1,
    date:dateStr,
    description:`${AUTO_DEBIT_PREFIX}${dateStr}] Auto Debet Harian`,
    amount,
    type:'expense',
    category_id:cat?Number(cat.id):null,
    category_name:AUTO_DEBIT_CATEGORY_NAME
  };
  await saveTransaction(tx);
  transactions.push(tx);
}
// Dipanggil sekali tiap app dibuka: catch-up hari yang kelewat kalau statusnya aktif,
// tapi kalau lagi nonaktif, cuma geser penanda "sudah dicek" tanpa nambah transaksi
// (jadi tidak numpuk pas diaktifkan lagi nanti).
async function runDailyAutoDebit(){
  if(!supabaseClient)return;
  await loadAutoDebitSettings();
  const today=getLocalDateString();
  if(!autoDebitSettings.last_run_date){
    // Pertama kali fitur ini dicek: jangan tembak mundur ke hari-hari sebelumnya.
    autoDebitSettings.last_run_date=today;
    try{await persistAutoDebitSettings();}catch(e){}
    return;
  }
  if(autoDebitSettings.last_run_date>=today)return; // sudah dicek hari ini
  if(autoDebitSettings.enabled){
    const amount=Math.round(Number(autoDebitSettings.amount||0));
    let cursor=nextDateStr(autoDebitSettings.last_run_date),guard=0;
    while(cursor<=today&&guard<366){
      try{await insertAutoDebitForDate(cursor,amount);}catch(e){console.warn('Auto debet gagal utk',cursor,e);}
      cursor=nextDateStr(cursor);guard++;
    }
  }
  autoDebitSettings.last_run_date=today;
  try{await persistAutoDebitSettings();}catch(e){}
}
async function toggleAutoDebit(enabled){
  const prev=autoDebitSettings.enabled;
  autoDebitSettings.enabled=!!enabled;
  try{
    if(enabled&&!prev){
      const today=getLocalDateString();
      const amount=Math.round(Number(autoDebitSettings.amount||0));
      if(amount>0)await insertAutoDebitForDate(today,amount);
      autoDebitSettings.last_run_date=today;
    }
    await persistAutoDebitSettings();
    showToast(enabled?'Auto Debet Harian diaktifkan':'Auto Debet Harian dinonaktifkan');
    await loadTransactions();
    render();renderAutoDebitModalContent();
  }catch(e){
    autoDebitSettings.enabled=prev;
    showToast('Gagal ubah status auto debet: '+(e.message||e));
    renderAutoDebitModalContent();
  }
}
function handleAutoDebitAmountPreview(inp){
  const v=getActualAmount(inp.value);
  const el=$('autoDebitAmountPreview');
  if(el)el.innerText=v>0?formatRupiah(v):'';
}
async function saveAutoDebitAmount(){
  const inp=$('autoDebitAmountInput');
  if(!inp)return;
  const val=getActualAmount(inp.value);
  if(val<=0){showToast('Isi nominal auto debet dulu');inp.focus();return;}
  try{
    autoDebitSettings.amount=val;
    await persistAutoDebitSettings();
    // Kalau statusnya lagi Aktif tapi hari ini belum kepotong (misal nominal baru
    // diisi SETELAH toggle di-ON-kan), langsung potong sekarang juga.
    if(autoDebitSettings.enabled){
      const today=getLocalDateString();
      const already=(transactions||[]).some(t=>isAutoDebitTx(t)&&t.date===today);
      if(!already){
        await insertAutoDebitForDate(today,val);
        autoDebitSettings.last_run_date=today;
        await persistAutoDebitSettings();
        await loadTransactions();
        render();
      }
    }
    showToast('Nominal auto debet disimpan: '+formatRupiah(val)+'/hari. Potongan yang sudah lewat tidak ikut berubah.');
    inp.value='';
    if($('autoDebitAmountPreview'))$('autoDebitAmountPreview').innerText='';
    renderAutoDebitSection();renderAutoDebitModalContent();
  }catch(e){showToast('Gagal simpan nominal auto debet: '+(e.message||e));}
}
function getAutoDebitTxRows(){return (transactions||[]).filter(isAutoDebitTx).sort((a,b)=>String(b.date).localeCompare(String(a.date)))}
function getAutoDebitTotal(monthOnly=false){
  const month=getLocalDateString().slice(0,7);
  return getAutoDebitTxRows().filter(t=>!monthOnly||String(t.date).startsWith(month)).reduce((s,t)=>s+Number(t.amount||0),0);
}
function renderAutoDebitSection(){
  const active=!!autoDebitSettings.enabled;
  if($('autoDebitAmountLarge'))$('autoDebitAmountLarge').innerText=formatRupiah(autoDebitSettings.amount||0)+' / hari';
  if($('autoDebitStatusText'))$('autoDebitStatusText').innerText=active?'Aktif':'Nonaktif';
  if($('autoDebitMonthTotal'))$('autoDebitMonthTotal').innerText=formatRupiah(getAutoDebitTotal(true));
  if($('autoDebitAllTotal'))$('autoDebitAllTotal').innerText=formatRupiah(getAutoDebitTotal(false));
}
function renderAutoDebitModalContent(){
  const active=!!autoDebitSettings.enabled;
  if($('autoDebitModalStatus'))$('autoDebitModalStatus').innerText=active?`Aktif — ${formatRupiah(autoDebitSettings.amount||0)}/hari`:'Nonaktif';
  const chk=$('autoDebitToggleInput');if(chk)chk.checked=active;
  const rows=getAutoDebitTxRows();
  if($('autoDebitHistoryCount'))$('autoDebitHistoryCount').innerText=rows.length+' data';
  const list=$('autoDebitHistoryList');
  if(list){
    list.innerHTML=rows.length?rows.slice(0,30).map(t=>`<div class="item" style="border-color:#fde68a;display:flex;justify-content:space-between;align-items:center"><div><b style="font-size:12px;color:#b45309">${escapeHtml(t.date)}</b><div class="small" style="color:#6b7280;margin-top:1px">Terpotong otomatis</div></div><b class="num" style="color:#b45309">-${formatRupiah(Number(t.amount||0))}</b></div>`).join(''):'<div class="empty" style="color:#b45309">Belum ada potongan.</div>';
  }
}
function openAutoDebitModal(){
  renderAutoDebitModalContent();
  const modal=$('autoDebitModal');
  if(modal)modal.classList.remove('hidden');
  bindGlobalKeyboardFix();
}
function closeAutoDebitModal(){
  const modal=$('autoDebitModal');
  if(modal)modal.classList.add('hidden');
  const inp=$('autoDebitAmountInput');
  if(inp)inp.value='';
  if($('autoDebitAmountPreview'))$('autoDebitAmountPreview').innerText='';
}
function initFirebase(){try{serverPusatClient=window.supabase.createClient(SERVER_PUSAT_URL,SERVER_PUSAT_ANON_KEY);firebaseDb=serverPusatClient;return true}catch(e){console.error(e);showToast('Server Pusat gagal aktif: '+e.message);return false}}
function renderTodayFirebaseIncomeHome(){
  // Card Pendapatan Hari Ini sudah digabung ke Cash Fisik — panggil renderCashFisik saja
  renderCashFisik(); return;
  // (kode lama di bawah tidak dipakai lagi)
  const totalEl=$('todayFirebaseIncomeHome'),infoEl=$('todayFirebaseIncomeInfo');
  const today=getLocalDateString();
  const manualRows=(transactions||[]).filter(t=>t.type==='income' && t.date===today && !isFirebaseUploaded(t));
  const manualTotal=manualRows.reduce((sum,t)=>sum+Number(t.amount||0),0);
  const fbTotal=Number(todayFirebaseIncomeTotal||0);
  // Hanya pengeluaran operasional toko yang mengurangi pendapatan hari ini di Home
  const opsRows=(transactions||[]).filter(t=>t.type==='expense' && t.date===today && isOpsExpense(t));
  const opsTotal=opsRows.reduce((sum,t)=>sum+Number(t.amount||0),0);
  const total=manualTotal+fbTotal-opsTotal;
  const fbCount=(todayFirebaseIncomeRows||[]).length;
  // Update total ops di home card
  const opsTodayHomeEl=$('opsTodayHomeTotal');
  if(opsTodayHomeEl)opsTodayHomeEl.innerText=formatRupiah(opsTotal);
  if(totalEl){totalEl.innerText=formatRupiah(total);totalEl.className='num '+(total>=0?'green':'red');totalEl.style.fontSize='24px';}
  // warna card berubah merah kalau pendapatan negatif
  const card=$('todayIncomeCard'),titleEl=$('todayIncomeSectionTitle');
  if(card){card.style.background=total<0?'#fff6f4':'#f3fbf6';card.style.borderColor=total<0?'#ffd7d0':'#ccefd9';}
  if(titleEl){titleEl.style.color=total<0?'var(--red)':'var(--green)';}
  if(infoEl){
    const parts=[];
    if(fbTotal>0)parts.push(`Server Pusat ${formatRupiah(fbTotal)} (${fbCount} trx)`);
    if(manualTotal>0)parts.push(`Manual ${formatRupiah(manualTotal)} (${manualRows.length} trx)`);
    if(opsTotal>0)parts.push(`Ops Toko -${formatRupiah(opsTotal)}`);
    infoEl.innerText=parts.length?parts.join(' · '):'Belum ada pendapatan hari ini';
  }
}
function startTodayFirebaseWatch(){
  if(!firebaseDb)return Promise.resolve();
  const today=getLocalDateString();
  if(todayFirebaseUnsub){todayFirebaseUnsub();todayFirebaseUnsub=null}
  return refreshFirebaseRowsOnce(today,'today').then(()=>{
    renderTodayFirebaseIncomeHome();
    renderZakatSection();
    renderProfitSummary();
    renderCashFisik();
  }).catch(err=>{
    console.error(err);
    if($('todayFirebaseIncomeInfo'))$('todayFirebaseIncomeInfo').innerText='Gagal baca Server Pusat hari ini';
  });
}
function changeFirebaseUploadDate(date){firebaseUploadDate=date||getLocalDateString();startFirebaseWatch(firebaseUploadDate)}
function refreshFirebaseUpload(){startFirebaseWatch(firebaseUploadDate||getLocalDateString());showToast('Data Server Pusat direfresh')}
function startFirebaseWatch(date){
  if(!firebaseDb)return;
  firebaseUploadDate=date||getLocalDateString();
  if($('firebaseUploadDate'))$('firebaseUploadDate').value=firebaseUploadDate;
  if(firebaseUnsub){firebaseUnsub();firebaseUnsub=null}
  return refreshFirebaseRowsOnce(firebaseUploadDate,'selected').then(async()=>{
    const qrisChangedSelected=await syncFirebaseQrisCashOut(firebaseIncomeRows,{quiet:true,date:firebaseUploadDate});
    if(qrisChangedSelected)await loadTransactions();
    renderFirebaseUploadCard();
    renderCashFisik();
  }).catch(err=>{console.error(err);showToast('Gagal baca Server Pusat: '+err.message)});
}


function getCurrentMonthRange(){
  const today=getLocalDateString();
  return {start:today.slice(0,7)+'-01', end:today, month:today.slice(0,7)};
}
function setMonthValidityUI(state,title,desc){
  const card=$('monthValidityCard'),t=$('monthValidityTitle'),d=$('monthValidityDesc'),btn=$('btnCheckMonthValid');
  if(!card||!t||!d)return;
  card.className='month-valid-card '+(state||'idle');
  t.innerText=title;
  d.innerText=desc;
  if(btn){btn.disabled=monthValidityBusy;btn.innerText=monthValidityBusy?'Cek...':'Cek';}
}
function updateMonthValidityIdle(){
  const r=getCurrentMonthRange();
  setMonthValidityUI('idle','Validasi Bulan Ini',`Cek ${r.start} s.d ${r.end}: pastikan omset Server Pusat sudah diupload ke Supabase.`);
}
async function checkMonthValidity(){
  if(!firebaseDb)return showToast('Server Pusat belum aktif');
  const r=getCurrentMonthRange();
  monthValidityBusy=true;
  setMonthValidityUI('idle','Mengecek Bulan...',`Sedang cek ${r.start} s.d ${r.end}`);
  try{
    const firebaseRows=normalizeFirebaseRows(await fetchFirebaseRowsByRange(r.start,r.end));
    const grouped={};
    firebaseRows.forEach(t=>{
      const date=t.dateKey;
      if(!date)return;
      if(!grouped[date])grouped[date]={firebaseTotal:0,count:0};
      grouped[date].firebaseTotal+=t.amount;
      grouped[date].count+=1;
    });
    const dates=Object.keys(grouped).sort();
    const missing=[]; const diff=[]; let totalUploaded=0;
    dates.forEach(date=>{
      const fb=Number(grouped[date].firebaseTotal||0);
      const uploaded=getUploadedFirebaseTransaction(date);
      const up=Number(uploaded?.amount||0);
      totalUploaded+=up;
      if(!uploaded)missing.push(date);
      else if(up!==fb)diff.push(date);
    });
    if(!dates.length){
      setMonthValidityUI('ok','Bulan Valid','Belum ada omset Server Pusat bulan ini. Tidak ada yang perlu diupload.');
    }else if(!missing.length&&!diff.length){
      setMonthValidityUI('ok','Bulan Valid',`${dates.length} hari omset Server Pusat sudah sinkron di Supabase. Total synced bulan: ${formatRupiah(totalUploaded)}.`);
    }else{
      const parts=[];
      if(missing.length)parts.push(`${missing.length} belum upload`);
      if(diff.length)parts.push(`${diff.length} selisih`);
      setMonthValidityUI(diff.length?'bad':'warn','Bulan Belum Valid',`${parts.join(' · ')}. Buka Cek Belum Sync lalu klik Sync sampai aman.`);
      if($('pendingStartDate'))$('pendingStartDate').value=r.start;
      if($('pendingEndDate'))$('pendingEndDate').value=r.end;
    }
  }catch(e){
    console.error(e);
    setMonthValidityUI('bad','Gagal Cek Bulan',e.message||'Gagal membaca data Server Pusat');
  }finally{
    monthValidityBusy=false;
    const btn=$('btnCheckMonthValid'); if(btn){btn.disabled=false;btn.innerText='Cek'}
  }
}

function setPendingThisMonth(show=true){
  const today=getLocalDateString();
  const start=today.slice(0,7)+'-01';
  if($('pendingStartDate'))$('pendingStartDate').value=start;
  if($('pendingEndDate'))$('pendingEndDate').value=today;
  if(show)showToast('Rentang diatur ke bulan ini');
}
function dateFromInputToMs(date){
  const parts=String(date||'').split('-').map(Number);
  if(parts.length!==3||!parts[0]||!parts[1]||!parts[2])return 0;
  return new Date(parts[0],parts[1]-1,parts[2]).getTime();
}
function validatePendingRange(start,end){
  const sMs=dateFromInputToMs(start),eMs=dateFromInputToMs(end);
  if(!sMs||!eMs)return 'Tanggal awal dan akhir wajib diisi';
  if(sMs>eMs)return 'Tanggal awal tidak boleh lebih besar dari tanggal akhir';
  const days=Math.round((eMs-sMs)/86400000)+1;
  if(days>370)return 'Maksimal scan 370 hari sekali cek biar ringan';
  return '';
}
function renderPendingUploadList(){
  const box=$('pendingUploadList'),sum=$('pendingUploadSummary'),status=$('pendingScanStatus');
  if(!box||!sum||!status)return;
  const items=pendingFirebaseUploads||[];
  const totalMissing=items.filter(x=>x.status==='missing').reduce((a,b)=>a+Number(b.firebaseTotal||0),0);
  const totalDiff=items.filter(x=>x.status==='diff').reduce((a,b)=>a+Math.abs(Number(b.firebaseTotal||0)-Number(b.uploadedAmount||0)),0);
  if(!items.length){
    status.className='firebase-status st-uploaded';status.innerText='Aman';
    sum.className='audit-box audit-ok';sum.innerText='Tidak ada pendapatan Server Pusat yang belum diupload pada rentang ini.';
    box.innerHTML='';return;
  }
  status.className='firebase-status st-update';status.innerText=`${items.length} Data`;
  sum.className='audit-box '+(items.some(x=>x.status==='missing')?'audit-warn':'audit-bad');
  sum.innerText=`Ditemukan ${items.length} tanggal perlu dicek. Belum upload: ${formatRupiah(totalMissing)} · Selisih: ${formatRupiah(totalDiff)}.`;
  box.innerHTML=items.map(x=>{
    const isToday=x.date===getLocalDateString();
    const isEOM=isLastDayOfMonth(x.date);
    const label=(isToday && !isEOM)?'HARI INI BELUM FINAL':(x.status==='missing'?'BELUM UPLOAD':'SELISIH');
    const cls=(isToday && !isEOM)?'st-pending':(x.status==='missing'?'st-pending':'st-update');
    const info=(isToday && !isEOM)
      ? `Server Pusat ${formatRupiah(x.firebaseTotal)} · data masih bisa berubah, upload besok`
      : (x.status==='missing'
        ? `Server Pusat ${formatRupiah(x.firebaseTotal)} · ${x.count} transaksi`
        : `Server Pusat ${formatRupiah(x.firebaseTotal)} · Supabase ${formatRupiah(x.uploadedAmount)}`);
    const btn=(isToday && !isEOM)
      ? `<button class="btn secondary" disabled>Lock</button>`
      : `<button class="btn" onclick="uploadPendingFirebaseDate('${x.date}')">${x.status==='missing'?'Sync':'Sync'}</button>`;
    return `<div class="pending-upload-row"><div style="min-width:0"><div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><b>${escapeHtml(x.date)}</b><span class="firebase-status ${cls}">${label}</span></div><div class="small" style="margin-top:3px">${escapeHtml(info)}</div></div>${btn}</div>`;
  }).join('');
}
async function scanPendingFirebaseUploads(){
  if(!firebaseDb)return showToast('Server Pusat belum aktif');
  const start=$('pendingStartDate')?.value||getLocalDateString();
  const end=$('pendingEndDate')?.value||getLocalDateString();
  const err=validatePendingRange(start,end);
  if(err)return showToast(err);
  const status=$('pendingScanStatus'),sum=$('pendingUploadSummary'),box=$('pendingUploadList');
  if(status){status.className='firebase-status st-pending';status.innerText='Scan...'}
  if(sum){sum.className='audit-box audit-warn';sum.innerText='Sedang scan Server Pusat dan membandingkan dengan Kas Pribadi...'}
  if(box)box.innerHTML='';
  try{
    const firebaseRows=normalizeFirebaseRows(await fetchFirebaseRowsByRange(start,end));
    const grouped={};
    firebaseRows.forEach(t=>{
      const date=t.dateKey;
      if(!date)return;
      if(!grouped[date])grouped[date]={date,firebaseTotal:0,count:0};
      grouped[date].firebaseTotal+=t.amount;
      grouped[date].count+=1;
    });
    pendingFirebaseUploads=Object.values(grouped).map(row=>{
      const uploaded=getUploadedFirebaseTransaction(row.date);
      const uploadedAmount=Number(uploaded?.amount||0);
      if(!uploaded)return {...row,uploadedAmount,status:'missing'};
      if(uploadedAmount!==Number(row.firebaseTotal||0))return {...row,uploadedAmount,status:'diff'};
      return null;
    }).filter(Boolean).sort((a,b)=>a.date.localeCompare(b.date));
    renderPendingUploadList();
  }catch(e){
    console.error(e);
    pendingFirebaseUploads=[];
    if(status){status.className='firebase-status st-pending';status.innerText='Error'}
    if(sum){sum.className='audit-box audit-bad';sum.innerText='Gagal scan Server Pusat: '+e.message}
    showToast('Gagal scan Server Pusat: '+e.message,5000);
  }
}
async function uploadPendingFirebaseDate(date){
  const item=(pendingFirebaseUploads||[]).find(x=>x.date===date);
  if(!item)return showToast('Data tidak ditemukan, scan ulang dulu');
  try{
    const freshRows=normalizeFirebaseRows(await fetchFirebaseRowsByRange(item.date,item.date));
    const freshTotal=sumFirebaseRows(freshRows.filter(t=>t.dateKey===item.date));
    await uploadFirebaseIncomeForDate(item.date,freshTotal,true);
    pendingFirebaseUploads=pendingFirebaseUploads.filter(x=>x.date!==date);
    renderPendingUploadList();
    showToast(`Sync ${item.date} berhasil`);
  }catch(e){showToast('Gagal cek ulang Server Pusat: '+e.message,5000)}
}
async function uploadFirebaseIncomeForDate(date,total,quiet=false){
  if(!supabaseClient)return showToast('Supabase belum aktif');
  if(date===getLocalDateString() && !isLastDayOfMonth(date))return showToast('Pendapatan hari ini belum final. Sync setelah ganti tanggal.');
  const uploadedBefore=getUploadedFirebaseTransaction(date);
  const safeTotal=Number(total||0);
  if(safeTotal<=0 && !uploadedBefore)return showToast('Omset Server Pusat kosong, tidak ada yang perlu disync');
  if(quiet && uploadedBefore && Number(uploadedBefore.amount||0)===safeTotal)return;
  // Sync berarti angka Kas Pribadi dibuat SAMA dengan Server Pusat, tapi record tetap LOCK dan tidak bisa dihapus manual.
  // Kalau Server Pusat sudah kosong setelah sebelumnya ada arsip, amount akan menjadi 0, bukan menghapus data.
  const row={id:getFirebaseUploadId(date),owner_id:OWNER_ID,date,description:`[SERVERPUSAT:${date}] Omset Kasir Server Pusat`,amount:safeTotal,type:'income'};
  try{
    const {error}=await supabaseClient.from('transactions').upsert(row,{onConflict:'id'});
    if(error)throw error;
    await loadTransactions();
    render();
    if(!quiet){
      showToast('Sync berhasil. Kas Pribadi sekarang sama dengan Server Pusat.');
      updateMonthValidityIdle();
    }
  }catch(e){if(!quiet)showToast('Gagal sync: '+e.message);else console.warn('Auto EOM sync gagal:',e);}
}
function renderFirebaseUploadCard(){
  const totalEl=$('firebaseUploadTotal'),statusEl=$('firebaseUploadStatus'),infoEl=$('firebaseUploadInfo'),btn=$('btnUploadFirebaseIncome'),auditEl=$('firebaseAuditInfo');
  if(!totalEl||!statusEl||!infoEl||!btn)return;
  totalEl.innerText=formatRupiah(firebaseIncomeTotal);
  const uploaded=getUploadedFirebaseTransaction(firebaseUploadDate);
  const uploadedAmount=Number(uploaded?.amount||0);
  const fbAmount=Number(firebaseIncomeTotal||0);
  const diff=fbAmount-uploadedAmount;
  const count=firebaseIncomeRows.length;
  const isToday=firebaseUploadDate===getLocalDateString();

  function setAudit(cls, text){
    if(!auditEl)return;
    auditEl.className='audit-box '+cls;
    auditEl.innerText=text;
  }

  const isEOM=isLastDayOfMonth(firebaseUploadDate);
  if(isToday && !isEOM){
    statusEl.className='firebase-status st-pending';statusEl.innerText='Hari Ini';
    infoEl.innerText=fbAmount>0?`${count} transaksi Server Pusat · belum final, upload besok`:`${firebaseUploadDate} · hari ini belum ada omset Server Pusat`;
    btn.disabled=true;btn.innerText='Belum Final';
    setAudit('audit-warn',`Audit ${firebaseUploadDate}: HARI INI DIKUNCI. Data masih bisa berubah, jadi belum bisa diupload ke Supabase sebelum ganti tanggal.`);
  }else if(!uploaded && fbAmount<=0){
    statusEl.className='firebase-status st-pending';statusEl.innerText='Belum Ada';
    infoEl.innerText=`${firebaseUploadDate} · belum ada omset Server Pusat`;
    btn.disabled=true;btn.innerText='Sync';
    setAudit('audit-warn',`Audit ${firebaseUploadDate}: Server Pusat kosong dan belum ada data sync Supabase.`);
  }else if(!uploaded){
    statusEl.className='firebase-status st-pending';statusEl.innerText='Belum Sync';
    infoEl.innerText=`${count} transaksi Server Pusat · belum masuk Kas Pribadi`;
    btn.disabled=false;btn.innerText='Sync';
    setAudit('audit-warn',`Audit ${firebaseUploadDate}: belum tersync ke Kas Pribadi. Selisih ${formatRupiah(fbAmount)}.`);
  }else if(uploadedAmount!==fbAmount){
    statusEl.className='firebase-status st-update';statusEl.innerText='Perlu Sync';
    infoEl.innerText=`Kas Pribadi ${formatRupiah(uploadedAmount)} · Server Pusat ${formatRupiah(fbAmount)}`;
    btn.disabled=false;btn.innerText='Sync';
    setAudit('audit-bad',`Audit ${firebaseUploadDate}: SELISIH ${formatRupiah(Math.abs(diff))}. Klik Sync agar Kas Pribadi sama dengan Server Pusat. Data tetap LOCK, bukan dihapus.`);
  }else{
    statusEl.className='firebase-status st-uploaded';statusEl.innerText='Sinkron';
    infoEl.innerText=`Sama · ${count} transaksi Server Pusat`;
    btn.disabled=true;btn.innerText='Sinkron';
    setAudit('audit-ok',`Audit ${firebaseUploadDate}: SAMA. Kas Pribadi = Server Pusat ${formatRupiah(fbAmount)}.`);
  }
}
async function uploadFirebaseIncome(){
  const date=firebaseUploadDate||getLocalDateString();
  try{
    const freshRows=await fetchFirebaseRowsByRange(date,date);
    firebaseIncomeRows=freshRows.filter(t=>t.dateKey===date);
    firebaseIncomeTotal=sumFirebaseRows(firebaseIncomeRows);
    const qrisChangedBeforeUpload=await syncFirebaseQrisCashOut(firebaseIncomeRows,{quiet:true,date:firebaseUploadDate});
    if(qrisChangedBeforeUpload)await loadTransactions();
    renderFirebaseUploadCard();
    renderCashFisik();
  }catch(e){showToast('Gagal cek ulang Server Pusat: '+e.message,5000);return;}
  await uploadFirebaseIncomeForDate(date,firebaseIncomeTotal,false);
}
function getDashboardTransactions(){
  // Dashboard utama wajib menghitung SEMUA data Supabase yang sudah tersimpan,
  // termasuk arsip SERVER LOCK. Jangan ikut filter Riwayat/Server Pusat.
  return transactions || [];
}
function renderZakatSection(){
  validateAndCancelInvalidZakat();
  // Zakat = 2.5% dari laba 20% data final sampai H-1.
  const totalProfit=getTotalProfit(),paid=getTotalProfitZakatPaid(),unpaid=getUnpaidProfit(),due=getCurrentZakatDue(),cutoff=getZakatCutoffDate();
  if($('zakatAmountLarge'))$('zakatAmountLarge').innerText=formatRupiah(due);
  if($('totalProfitDisplay'))$('totalProfitDisplay').innerText=formatRupiah(totalProfit);
  if($('totalZakatPaidProfit'))$('totalZakatPaidProfit').innerText=formatRupiah(paid);
  if($('unpaidProfitDisplay'))$('unpaidProfitDisplay').innerText=formatRupiah(unpaid);
  if($('zakatBasisInfo'))$('zakatBasisInfo').innerText=`Zakat dihitung dari data final sampai ${cutoff} (H-1). Transaksi hari ini belum ikut dan akan masuk hitungan besok setelah Server Pusat sync/LOCK.`;
  const pay=$('payZakatBtn'),zs=$('zakatPaymentStatusText');
  if(!pay||!zs)return;
  if(totalProfit<=0){zs.innerText=`Belum ada laba final sampai ${cutoff}`;pay.disabled=true;pay.style.opacity=.5}
  else if(due<=0){zs.innerText=`Zakat lunas ✓ sampai ${cutoff}`;pay.disabled=true;pay.style.opacity=.5}
  else{zs.innerText=`Wajib bayar 2.5% dari laba final sampai ${cutoff}: Rp${formatRupiah(unpaid).replace('Rp','')}`;pay.disabled=false;pay.style.opacity=1}
  const h=getZakatHistory(),prev=$('zakatHistoryPreview'),mini=$('zakatHistoryMiniList');
  if(!prev||!mini)return;
  if(h.length){prev.style.display='flex';const valid=h.filter(x=>!x.cancelled).slice(-2).reverse();mini.innerHTML=valid.length?valid.map(x=>`<span class="chip">${formatRupiah(x.zakatPaid)}</span>`).join(''):'<span class="chip">Zakat batal</span>'}
  else prev.style.display='none';
}
function render(){
  updateNetSummary();
  renderTodayFirebaseIncomeHome();
  renderProfitSummary();
  renderDebtSummary();
  renderPiutangPage();
  renderGoldSection();
  renderStockWatchSection();
  renderCashDrawerPage();

  // Ringkasan dashboard utama: semua data yang sudah masuk Supabase.
  // Ini yang membuat Saldo Bersih langsung berubah setelah upload omset Server Pusat.
  const dashboardRows=getDashboardTransactions();
  const today=getLocalDateString(), thisMonth=today.slice(0,7);
  let totalIn=0,piutangIn=0,goldSellIn=0,saldoAwalIn=0,totalOut=0,todayOut=0,monthOut=0,totalStockOut=0;
  dashboardRows.forEach(t=>{
    if(t.type==='income'){
      if(isPiutangPaymentTx(t))piutangIn+=Number(t.amount||0);
      else if(isGoldSellTx(t))goldSellIn+=Number(t.amount||0);
      else if(isSaldoAwalTx(t))saldoAwalIn+=Number(t.amount||0);
      else totalIn+=Number(t.amount||0);
    }else if(isStockPurchaseTx(t)){
      // Belanja barang toko mengurangi Saldo Bersih, tidak masuk Pengeluaran / Sisa Operasional
      totalStockOut+=Number(t.amount||0);
    }else if(isBusinessExpense(t)){
      // cashout (QRIS/Tabungan) & pengeluaran sumber Dana Darurat tidak memotong kas/laba
      totalOut+=Number(t.amount||0);
      if(t.date===today)todayOut+=Number(t.amount||0);
      if(String(t.date||'').startsWith(thisMonth))monthOut+=Number(t.amount||0);
    }
  });
  // Tambah Server Pusat hari ini ke totalIn jika belum di-sync (agar autoProfit & saldo realtime)
  const fbTodayVal=Number(todayFirebaseIncomeTotal||0);
  const uploadedTodayCheck=getUploadedFirebaseTransaction(today);
  const totalInWithFirebase=totalIn+(fbTodayVal>0&&!uploadedTodayCheck?fbTodayVal:0);
  const debtSummary=getDebtSummary(dashboardRows);
  const debtBalance=debtSummary.borrowed-debtSummary.paid;
  const profit=computeEstimatedGrossProfit(totalInWithFirebase).totalProfit;
  const saldoAwalTableTotal=getOpeningBalanceTotal(null,{respectArchiveDedupe:true});
  const saldoAwalRawTotal=getOpeningBalanceTotal(null,{respectArchiveDedupe:false});
  const saldoAwalSkipped=Math.max(0,saldoAwalRawTotal-saldoAwalTableTotal);
  const saldoAwalGrand=saldoAwalIn+saldoAwalTableTotal;
  const net=totalInWithFirebase+piutangIn+goldSellIn+saldoAwalGrand-totalOut-totalStockOut+debtBalance;
  $('totalIncome').innerText=formatRupiah(totalInWithFirebase);
  $('totalExpense').innerText=formatRupiah(todayOut);   // hero: hari ini
  $('autoProfit').innerText=formatRupiah(profit);
  if($('autoProfitHero'))$('autoProfitHero').innerText=formatRupiah(profit);
  $('netBalance').innerText=formatRupiah(net);
  const saHero=$('saldoAwalHeroNote');
  if(saHero){
    if(saldoAwalGrand>0){saHero.style.display='block';saHero.innerText=`Termasuk Saldo Awal +${formatRupiah(saldoAwalGrand)} (tabel khusus, kebal reset · tap kelola)`;}
    else if(saldoAwalSkipped>0){saHero.style.display='block';saHero.innerText=`Saldo Awal +${formatRupiah(saldoAwalSkipped)} otomatis digabung ke Arsip Samsung (anti double-count)`;}
    else{saHero.style.display='none';saHero.innerText='';}
  }
  // Card Sisa Operasional bawah disamakan dengan Ringkasan Laba.
  // Sebelumnya card ini memakai semua data/kumulatif, sedangkan Ringkasan Laba memakai filter
  // today/month/year/custom. Akibatnya angka sisa operasional bisa terlihat berbeda.
  const opDataForCard=getProfitSummaryData(currentProfitFilter);
  const manualIn=opDataForCard?Number(opDataForCard.manualIncome||0):0;
  if($('manualIncomeTotalDisplay'))$('manualIncomeTotalDisplay').innerText=formatRupiah(manualIn);
  const opProfit=opDataForCard?Number(opDataForCard.laba||0):profit;
  const opSpent=opDataForCard?Number(opDataForCard.totalExpense||0):totalOut;
  const stockSpentPeriod=opDataForCard?Number(opDataForCard.stockPurchase||0):totalStockOut;
  const modalSharePeriod=opDataForCard?Number(opDataForCard.modalShare||0):Math.max(0,roundRp(totalInWithFirebase-profit));
  if($('stockPurchaseSummaryAmt'))$('stockPurchaseSummaryAmt').innerText=formatRupiah(stockSpentPeriod);
  if($('stockPurchaseModalShare'))$('stockPurchaseModalShare').innerText=formatRupiah(modalSharePeriod);
  if($('stockPurchaseAllTotal'))$('stockPurchaseAllTotal').innerText=formatRupiah(totalStockOut);
  const spFilterLabel={today:'Hari Ini',month:'Bulan Ini',year:'Tahun Ini',custom:'Custom'}[currentProfitFilter]||'Periode Aktif';
  if($('stockPurchaseFilterLabel'))$('stockPurchaseFilterLabel').innerText=`Filter ${spFilterLabel} · Potong Saldo Bersih, tidak masuk Pengeluaran`;
  const remainingOps=opProfit-opSpent;
  $('spendingLimit').innerText=formatRupiah(todayOut);  // stat card home: hari ini
  $('operationalUsed').innerText=formatRupiah(remainingOps);
  $('operationalTotal').innerText=formatRupiah(opProfit);
  const spentEl=$('operationalSpent');if(spentEl)spentEl.innerText=formatRupiah(opSpent);
  // Riwayat: pengeluaran sesuai filter aktif + semua
  if($('expenseAllSummary'))$('expenseAllSummary').innerText=formatRupiah(totalOut);
  // Stat card kiri ikut filter aktif
  const s2=$('filterStartDate')?$('filterStartDate').value:'', e2=$('filterEndDate')?$('filterEndDate').value:'';
  let filteredOut=0, filteredLabel='Pengeluaran Hari Ini';
  if(currentFilter==='today'){
    filteredOut=todayOut; filteredLabel='Pengeluaran Hari Ini';
  } else if(currentFilter==='month'){
    filteredOut=monthOut; filteredLabel='Pengeluaran Bulan Ini';
  } else if(currentFilter==='range'){
    filteredOut=dashboardRows.filter(t=>isBusinessExpense(t)&&t.date>=s2&&t.date<=e2).reduce((a,t)=>a+Number(t.amount||0),0);
    filteredLabel=s2&&e2?`Pengeluaran ${s2.slice(5)} s.d ${e2.slice(5)}`:'Pengeluaran Custom';
  } else {
    filteredOut=totalOut; filteredLabel='Total Semua Pengeluaran';
  }
  if($('expenseFilteredSummary'))$('expenseFilteredSummary').innerText=formatRupiah(filteredOut);
  if($('expenseFilteredLabel'))$('expenseFilteredLabel').innerText=filteredLabel;

  renderZakatSection();
  renderEmergencyFundSection();
  renderSalaryFundSection();
  renderAutoDebitSection();

  const over=opSpent>opProfit&&opProfit>0;
  const opCard=$('operationalCard');
  if(opCard){
    opCard.classList.remove('safe','danger');
    opCard.classList.add(over?'danger':'safe');
  }
  $('limitWarning').innerText=over?'Over budget: pengeluaran lebih dari 20% omset periode ini':'';
  $('statusText').innerText=over?'Bahaya':'Aman';
  $('statusBadge').style.background=over?'#fff0ee':'#e9f7ef';
  $('statusBadge').style.color=over?'#c0392b':'#176b43';

  // List Riwayat tetap mengikuti filter yang sedang dipilih.
  renderActiveFilterChip();
  const f=getFilteredTransactions();
  const periodIncome=f.reduce((sum,t)=>t.type==='income'?sum+Number(t.amount||0):sum,0);
  // cashout (QRIS/Tabungan) tidak dihitung sebagai pengeluaran di summary
  const list=$('transactionList');
  const more=$('transactionListMore');
  if(!list){renderFirebaseUploadCard();return}
  if(more)more.innerHTML='';
  if(!f.length){list.innerHTML='<div class="empty">Belum ada transaksi</div>';renderFirebaseUploadCard();return}
  const periodExpenseReal=f.filter(isBusinessExpense).reduce((sum,t)=>sum+Number(t.amount||0),0);
  const periodStockOut=f.filter(isStockPurchaseTx).reduce((sum,t)=>sum+Number(t.amount||0),0);
  $('currentPeriodLabel').innerText=`${getPeriodLabel()} · ${formatRupiah(periodIncome-periodExpenseReal-periodStockOut)}`;
  const visibleRows=f.slice(0,Math.max(HISTORY_PAGE_SIZE,historyVisibleCount));
  list.innerHTML=visibleRows.map(t=>renderHistoryTransactionCard(t)).join('');
  if(more)more.innerHTML=f.length>visibleRows.length?`<button class="load-more-btn" type="button" onclick="loadMoreTransactions()">Muat lebih banyak (${visibleRows.length}/${f.length})</button>`:(f.length>HISTORY_PAGE_SIZE?`<div class="empty compact-empty">Semua ${f.length} data sudah tampil</div>`:'');
  renderFirebaseUploadCard();
}
function escapeHtml(s){return String(s).replace(/[&<>"]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[m]))}
function getTransactionDetailMeta(t={}){
  const co=isCashOut(t),stock=isStockPurchaseTx(t),stockLaci=isStockPurchaseLaciTx(t),saldoAwal=isSaldoAwalTx(t),debt=isDebtTx(t),zakat=isZakatExpenseTx(t),gold=isGoldPurchaseTx(t),goldSell=isGoldSellTx(t),efFunded=isEmergencyFundedTx(t),laciFunded=isLaciFundedTx(t),emergency=isEmergencyFundTx(t),drawer=isCashDrawerAdjustmentTx(t),autodebit=isAutoDebitTx(t);
  let desc='';
  if(co)desc=cleanCashOutDesc(t.description);
  else if(stock)desc=cleanStockPurchaseDesc(t.description);
  else if(saldoAwal)desc=cleanSaldoAwalDesc(t.description);
  else if(debt)desc=cleanDebtDesc(t.description);
  else if(zakat)desc=cleanZakatDesc(t.description);
  else if(gold||goldSell)desc=cleanGoldDesc(t.description);
  else if(efFunded)desc=cleanEmergencyFundedDesc(t.description);
  else if(laciFunded)desc=cleanLaciFundedDesc(t.description);
  else if(emergency)desc='Tabungan Dana Darurat';
  else if(drawer)desc=cleanCashDrawerAdjustmentDesc(t.description);
  else if(autodebit)desc=cleanAutoDebitDesc(t.description);
  else desc=cleanFirebaseDesc(t.description);
  const label=drawer?(t.type==='income'?CASH_DRAWER_PLUS_CATEGORY_NAME:CASH_DRAWER_MINUS_CATEGORY_NAME):(goldSell?'Jual Emas -> Kas Utama':(saldoAwal?SALDO_AWAL_CATEGORY_NAME:(stock?STOCK_PURCHASE_CATEGORY_NAME:(t.type==='income'?(isFirebaseUploaded(t)||t.__firebasePreview?'Pendapatan Server Pusat':'Pendapatan Manual'):(debt?(isDebtIn(t)?'Pinjam Uang':'Bayar Pokok Hutang'):getExpenseCategoryName(t))))));
  const isIn=t.type==='income'||isDebtIn(t);
  const sign=isIn?'+':'-';
  const color=saldoAwal?'#0284c7':(t.type==='income'?'var(--green)':(stock?'#0f766e':(efFunded?'#1d4ed8':(co?'#0369a1':(isDebtIn(t)?'#92400e':(isDebtPay(t)?'#15803d':'var(--red)'))))));
  const icon=drawer?'L':(stock?'B':(debt?'H':(t.type==='income'?'+':'-')));
  const chipClass=t.type==='expense'&&!co&&!efFunded&&!stock?'redchip':'';
  const sourceBadgeHtml=saldoAwal
    ?'<span class="saldo-awal-badge">Tambah Saldo Bersih · Bukan Omzet/Laba</span>'
    :(stock
      ?(`<span class="stock-source-badge">Potong Saldo Bersih · Bukan Pengeluaran</span>${stockLaci?'<span class="laci-source-badge">Pakai Cash Laci</span>':''}`)
      :(efFunded
        ?'<span class="ef-source-badge">Sumber: Dana Darurat · Tidak potong Kas/Laba</span>'
        :(laciFunded
          ?'<span class="laci-source-badge">Pakai Cash Laci</span>'
          :(goldSell?'<span class="gold-sell-badge">Masuk Kas Utama</span>':(gold?'<span class="gold-source-badge">Kas Utama</span>':'')))));
  return {desc:desc||label,label,sign,color,icon,iconClass:isIn?'in':'out',chipClass,sourceBadgeHtml};
}
function renderTransactionDetailCard(t={},opts={}){
  const meta=getTransactionDetailMeta(t);
  const action=opts.actionHtml||'';
  const rightClass=action?'right history-action-stack':'right';
  const amt = Math.abs(Number(t.amount||0));
  // Jika expense negatif (offset piutang), kita bisa beri warna hijau atau tetap merah dengan tanda +
  const signOverride = Number(t.amount) < 0 && t.type === 'expense' ? '+' : meta.sign;
  const colorOverride = Number(t.amount) < 0 && t.type === 'expense' ? 'var(--green)' : meta.color;
  return `<div class="item transaction-detail-card"><div class="left"><div class="icon ${meta.iconClass}">${meta.icon}</div><div class="desc"><b>${escapeHtml(meta.desc)}</b><small>${escapeHtml(t.date||'')}</small><div><span class="category-chip ${meta.chipClass}">${escapeHtml(meta.label)}</span>${meta.sourceBadgeHtml||''}</div></div></div><div class="${rightClass}"><b class="num" style="color:${colorOverride}">${signOverride}${formatRupiah(amt).replace('Rp','')}</b>${action}</div></div>`;
}
function isProtectedServerPusatOmsetTx(t={}){
  return /Omset Server Pusat Hari Ini/i.test(cleanFirebaseDesc(t&&t.description));
}
function canEditExpenseMeta(t={}){
  if(!t||t.type!=='expense'||t.__firebasePreview)return false;
  const desc=String(t.description||'');
  if(isCashOut(t)||isEmergencyFundedTx(t)||isEmergencyFundTx(t)||isAutoEmergencyFundTx(t))return false;
  if(isZakatExpenseTx(t)||isGoldPurchaseTx(t)||isDebtTx(t)||isCashDrawerAdjustmentTx(t))return false;
  if(isAutoDebitTx(t)||isSalaryFundTx(t)||isPiutangExpenseTx(t)||isFirebaseUploaded(t))return false;
  if(desc.startsWith('[AUTO-HUTANG-STAFF:'))return false;
  if(/^Memo\s+/i.test(desc)&&/ambil bonus/i.test(desc))return false;
  return true;
}
function renderHistoryTransactionCard(t={}){
  if(isProtectedServerPusatOmsetTx(t))return renderTransactionDetailCard(t,{actionHtml:''});
  const canEdit=canEditExpenseMeta(t);
  const editBtn=canEdit?`<button class="mini-btn history-edit-btn" onclick="openEditExpenseMetaModal(${Number(t.id)})" type="button" title="Pindah kategori / sumber dana" aria-label="Pindah kategori">${isOpsExpense(t)?'Pindah':'Ubah'}</button>`:'';
  const delBtn=`<button class="x history-delete-btn" onclick="deleteTransaction(${Number(t.id)})" type="button" title="Hapus transaksi" aria-label="Hapus transaksi">×</button>`;
  const action=`<div class="history-btn-row">${editBtn}${delBtn}</div>`;
  return renderTransactionDetailCard(t,{actionHtml:action});
}
function normalizeCategoryForBackup(c,i){
  return {
    id:Number(c&&c.id)||Date.now()+i,
    owner_id:OWNER_ID,
    name:String(c&&c.name||'').trim(),
    sort_order:Number(c&& (c.sort_order ?? c.sortOrder) || ((i+1)*10)),
    created_at:(c&&c.created_at)||new Date().toISOString(),
    updated_at:(c&&c.updated_at)||new Date().toISOString()
  };
}
function stripSamsungArchiveMeta(list){
  return (list||[]).map(item=>{
    if(!item||typeof item!=='object')return item;
    const {_fromSamsungArchive,...clean}=item;
    return clean;
  });
}
function getBackupPayload(){
  return {
    app:'alfajri-finance',
    backupVersion:5,
    includeServerLock:true,
    exportedAt:getWibDateTimeString?getWibDateTimeString():new Date().toISOString(),
    owner_id:OWNER_ID,
    transactions:stripSamsungArchiveMeta(transactions||[]),
    zakatHistory:stripSamsungArchiveMeta(getZakatHistory?getZakatHistory():(zakatHistory||[])),
    emergencyFundHistory:getEmergencyFundHistory?getEmergencyFundHistory():(emergencyFundHistory||[]),
    emergencyFundEntries:(emergencyFundHistory||[]),
    goldPurchases:(goldPurchases||[]),
    openingBalances:getOpeningBalances(),
    autoDebitSettings:autoDebitSettings?{enabled:!!autoDebitSettings.enabled,amount:Number(autoDebitSettings.amount||0),last_run_date:autoDebitSettings.last_run_date||null}:null,
    cashDrawerAudits:stripSamsungArchiveMeta((cashDrawerAudits||[]).map(normalizeCashDrawerAudit)),
    expenseCategories:(expenseCategories||[]).map(normalizeCategoryForBackup).filter(c=>c.name),
    receivables:Array.isArray(receivables)?receivables:[],
    salaryTargets:stripSamsungArchiveMeta(Array.isArray(salaryTargets)?salaryTargets:[])
  };
}
let pendingXlsxRestorePayload = null;
function openBackupModal(){
  $('backupOptionModal').classList.remove('hidden')
}
function closeBackupModal(){$('backupOptionModal').classList.add('hidden')}
function setImportXlsxStatus(msg=''){
  const el=$('importXlsxStatus');
  if(!el)return;
  if(!msg){el.classList.add('hidden');el.textContent='';}
  else{el.classList.remove('hidden');el.textContent=msg;}
}
function showImportModal(){
  closeBackupModal();
  pendingXlsxRestorePayload=null;
  setImportXlsxStatus('');
  if($('importJsonFile'))$('importJsonFile').value='';
  $('importModal').classList.remove('hidden');
}
function closeImportModal(){
  $('importModal').classList.add('hidden');
  pendingXlsxRestorePayload=null;
  setImportXlsxStatus('');
  if($('importDataText'))$('importDataText').value='';
  if($('importJsonFile'))$('importJsonFile').value='';
}
function parseExcelDateCell(val){
  if(val===null||val===undefined||val==='')return '';
  if(typeof val==='number'&&typeof XLSX!=='undefined'&&XLSX.SSF?.parse_date_code){
    const d=XLSX.SSF.parse_date_code(val);
    if(d&&d.y&&d.m&&d.d)return `${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')}`;
  }
  const s=String(val).trim();
  if(/^\d{4}-\d{2}-\d{2}/.test(s))return s.slice(0,10);
  const dmy=s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/);
  if(dmy)return `${dmy[3]}-${String(dmy[2]).padStart(2,'0')}-${String(dmy[1]).padStart(2,'0')}`;
  return '';
}
function parseExcelNumCell(val){
  if(typeof val==='number'&&Number.isFinite(val))return Math.round(val);
  const raw=String(val??'').trim();
  if(!raw)return 0;
  const cleaned=raw.replace(/rp/ig,'').replace(/\s+/g,'').replace(/\./g,'').replace(/,/g,'.');
  const n=Number(cleaned);
  return Number.isFinite(n)?Math.round(n):0;
}
function parseKasBackupXlsxWorkbook(wb){
  const sheetNames=Array.isArray(wb?.SheetNames)?wb.SheetNames:[];
  const findSheet=(...cands)=>cands.find(c=>sheetNames.some(s=>s.toLowerCase()===c.toLowerCase()));
  const getRows=(name)=>{
    const real=sheetNames.find(s=>s.toLowerCase()===String(name||'').toLowerCase());
    if(!real||!wb.Sheets[real])return [];
    return XLSX.utils.sheet_to_json(wb.Sheets[real],{header:1,raw:true,defval:''});
  };
  const normCol=v=>String(v||'').trim().toLowerCase().replace(/\s+/g,' ');
  const txs=[];
  const catNames=new Set();
  const baseId=Date.now();
  let seq=0;
  const nextId=()=>baseId+(seq++);

  // 1. Utama: Sheet "Semua Transaksi"
  const sAll=findSheet('Semua Transaksi');
  if(sAll){
    const aoa=getRows(sAll);
    const hdrIdx=aoa.findIndex(r=>r.some(c=>normCol(c)==='tanggal')&&r.some(c=>normCol(c).startsWith('nominal')));
    if(hdrIdx>=0){
      const hdr=aoa[hdrIdx].map(normCol);
      const col=n=>hdr.findIndex(h=>h===n||h.startsWith(n));
      const iDate=col('tanggal'), iDesc=col('deskripsi'), iJenis=col('jenis'), iKat=col('kategori'), iSrc=col('sumber'), iNom=col('nominal'), iStat=col('status');
      for(let r=hdrIdx+1;r<aoa.length;r++){
        const row=aoa[r]||[];
        const date=parseExcelDateCell(row[iDate]);
        if(!date)continue;
        const descRaw=String(row[iDesc]||'').trim();
        const jenis=String(row[iJenis]||'').trim();
        const kat=String(row[iKat]||'').trim();
        const src=String(row[iSrc]||'').trim();
        const status=String(iStat>=0?row[iStat]:'').trim();
        const amount=parseExcelNumCell(row[iNom]);
        if(/live\s*server/i.test(status)||/live/i.test(src))continue;
        let type='expense', description=descRaw||'Pengeluaran', category_name=kat||'Lainnya';
        if(/saldo\s*awal/i.test(jenis)||/saldo\s*awal/i.test(kat)){
          type='income';
          const clean=String(descRaw||'').replace(/^\[SALDO_AWAL\]\s*/i,'').trim()||SALDO_AWAL_CATEGORY_NAME;
          description=`${SALDO_AWAL_PREFIX}${clean}`;
          category_name=SALDO_AWAL_CATEGORY_NAME;
        }else if(/pemasukan/i.test(jenis)){
          type='income';
          category_name='Pemasukan';
          if(/server\s*lock/i.test(src)||/server\s*lock/i.test(status)){
            description=descRaw.startsWith('[FIREBASE:')?descRaw:`[FIREBASE:${date}] ${descRaw||'Omset Kasir Server Pusat'}`;
          }else{
            description=descRaw||'Pemasukan Manual';
          }
        }else if(/cash\s*out/i.test(jenis)){
          type='expense';
          let coType='lainnya';
          if(/tabungan/i.test(kat))coType='tabungan';
          else if(/qris/i.test(kat))coType='qris';
          description=descRaw.startsWith('[CASHOUT:')?descRaw:`${CASHOUT_PREFIX}${coType}] ${descRaw||kat||'Cash Out'}`;
          category_name=kat||'Cash Out';
        }else if(/belanja\s*barang/i.test(jenis)||/belanja\s*barang\s*toko/i.test(kat)){
          type='expense';
          const clean=stripExpenseSourcePrefixes(descRaw)||STOCK_PURCHASE_CATEGORY_NAME;
          const fromLaci=/laci/i.test(src);
          description=fromLaci?`${STOCK_PURCHASE_PREFIX}${LACI_FUNDED_PREFIX}${clean}`:`${STOCK_PURCHASE_PREFIX}${clean}`;
          category_name=STOCK_PURCHASE_CATEGORY_NAME;
        }else if(/hutang/i.test(jenis)){
          if(/pinjam/i.test(kat)){
            type=DEBT_IN_TYPE;
            description=descRaw.startsWith(DEBT_IN_PREFIX)?descRaw:`${DEBT_IN_PREFIX}${descRaw||'Pinjam Uang'}`;
          }else{
            type=DEBT_PAY_TYPE;
            description=descRaw.startsWith(DEBT_PAY_PREFIX)?descRaw:`${DEBT_PAY_PREFIX}${descRaw||'Bayar Pokok Hutang'}`;
          }
          category_name=kat||'Hutang';
        }else{
          type='expense';
          description=descRaw||kat||'Pengeluaran';
          if(category_name&&!/^(cash out|pendapatan|pinjam|bayar pokok)/i.test(category_name))catNames.add(category_name);
        }
        txs.push({id:nextId(),date,description,amount,type,category_name});
      }
    }
  }else{
    // Fallback jika workbook tidak punya sheet "Semua Transaksi"
    const sInc=findSheet('Pendapatan');
    if(sInc){
      const aoa=getRows(sInc);
      const hdrIdx=aoa.findIndex(r=>r.some(c=>normCol(c)==='tanggal')&&r.some(c=>normCol(c).startsWith('nominal')));
      if(hdrIdx>=0){
        const hdr=aoa[hdrIdx].map(normCol);
        const iDate=hdr.indexOf('tanggal'), iDesc=hdr.indexOf('deskripsi'), iSrc=hdr.indexOf('sumber'), iNom=hdr.findIndex(h=>h.startsWith('nominal'));
        for(let r=hdrIdx+1;r<aoa.length;r++){
          const row=aoa[r]||[], date=parseExcelDateCell(row[iDate]);
          if(!date)continue;
          const descRaw=String(row[iDesc]||'').trim(), src=String(row[iSrc]||'').trim();
          if(/live/i.test(src))continue;
          const description=/server\s*lock/i.test(src)?(descRaw.startsWith('[FIREBASE:')?descRaw:`[FIREBASE:${date}] ${descRaw||'Omset Kasir Server Pusat'}`):(descRaw||'Pemasukan Manual');
          txs.push({id:nextId(),date,description,amount:parseExcelNumCell(row[iNom]),type:'income',category_name:'Pemasukan'});
        }
      }
    }
    const sExp=findSheet('Pengeluaran');
    if(sExp){
      const aoa=getRows(sExp);
      const hdrIdx=aoa.findIndex(r=>r.some(c=>normCol(c)==='tanggal')&&r.some(c=>normCol(c).startsWith('nominal')));
      if(hdrIdx>=0){
        const hdr=aoa[hdrIdx].map(normCol);
        const iDate=hdr.indexOf('tanggal'), iDesc=hdr.indexOf('deskripsi'), iKat=hdr.indexOf('kategori'), iNom=hdr.findIndex(h=>h.startsWith('nominal'));
        for(let r=hdrIdx+1;r<aoa.length;r++){
          const row=aoa[r]||[], date=parseExcelDateCell(row[iDate]);
          if(!date)continue;
          const kat=String(row[iKat]||'Lainnya').trim()||'Lainnya';
          catNames.add(kat);
          txs.push({id:nextId(),date,description:String(row[iDesc]||kat).trim(),amount:parseExcelNumCell(row[iNom]),type:'expense',category_name:kat});
        }
      }
    }
    const sCo=findSheet('Cash Out');
    if(sCo){
      const aoa=getRows(sCo);
      const hdrIdx=aoa.findIndex(r=>r.some(c=>normCol(c)==='tanggal')&&r.some(c=>normCol(c).startsWith('nominal')));
      if(hdrIdx>=0){
        const hdr=aoa[hdrIdx].map(normCol);
        const iDate=hdr.indexOf('tanggal'), iDesc=hdr.findIndex(h=>h==='keterangan'||h==='deskripsi'), iKat=hdr.findIndex(h=>h.includes('jenis')), iNom=hdr.findIndex(h=>h.startsWith('nominal'));
        for(let r=hdrIdx+1;r<aoa.length;r++){
          const row=aoa[r]||[], date=parseExcelDateCell(row[iDate]);
          if(!date)continue;
          const kat=String(row[iKat]||'').trim(), descRaw=String(row[iDesc]||'').trim();
          const coType=/tabungan/i.test(kat)?'tabungan':(/qris/i.test(kat)?'qris':'lainnya');
          txs.push({id:nextId(),date,description:descRaw.startsWith('[CASHOUT:')?descRaw:`${CASHOUT_PREFIX}${coType}] ${descRaw||'Cash Out'}`,amount:parseExcelNumCell(row[iNom]),type:'expense',category_name:kat||'Cash Out'});
        }
      }
    }
    const sStock=findSheet('Belanja Toko');
    if(sStock){
      const aoa=getRows(sStock);
      const hdrIdx=aoa.findIndex(r=>r.some(c=>normCol(c)==='tanggal')&&r.some(c=>normCol(c).startsWith('nominal')));
      if(hdrIdx>=0){
        const hdr=aoa[hdrIdx].map(normCol);
        const iDate=hdr.indexOf('tanggal'), iDesc=hdr.indexOf('deskripsi'), iSrc=hdr.indexOf('sumber'), iNom=hdr.findIndex(h=>h.startsWith('nominal'));
        for(let r=hdrIdx+1;r<aoa.length;r++){
          const row=aoa[r]||[], date=parseExcelDateCell(row[iDate]);
          if(!date)continue;
          const descRaw=String(row[iDesc]||'').trim(), src=String(row[iSrc]||'').trim();
          const clean=stripExpenseSourcePrefixes(descRaw)||STOCK_PURCHASE_CATEGORY_NAME;
          const fromLaci=/laci/i.test(src);
          txs.push({id:nextId(),date,description:fromLaci?`${STOCK_PURCHASE_PREFIX}${LACI_FUNDED_PREFIX}${clean}`:`${STOCK_PURCHASE_PREFIX}${clean}`,amount:parseExcelNumCell(row[iNom]),type:'expense',category_name:STOCK_PURCHASE_CATEGORY_NAME});
        }
      }
    }
  }

  // 2. Kategori dari sheet Kategori Pengeluaran
  const sKat=findSheet('Kategori Pengeluaran');
  if(sKat){
    const aoa=getRows(sKat);
    const hdrIdx=aoa.findIndex(r=>r.some(c=>normCol(c)==='kategori'));
    if(hdrIdx>=0){
      const iKat=aoa[hdrIdx].map(normCol).indexOf('kategori');
      for(let r=hdrIdx+1;r<aoa.length;r++){
        const nm=String((aoa[r]||[])[iKat]||'').trim();
        if(nm&&!/^total$/i.test(nm))catNames.add(nm);
      }
    }
  }

  // 3. Zakat
  const zakatHistory=[];
  const sZakat=findSheet('Zakat');
  if(sZakat){
    const aoa=getRows(sZakat);
    const hdrIdx=aoa.findIndex(r=>r.some(c=>normCol(c)==='tanggal')&&r.some(c=>normCol(c).includes('zakat dibayar')));
    if(hdrIdx>=0){
      const hdr=aoa[hdrIdx].map(normCol);
      const iDate=hdr.indexOf('tanggal'), iLaba=hdr.findIndex(h=>h.startsWith('dari laba')), iPaid=hdr.findIndex(h=>h.startsWith('zakat dibayar')), iStat=hdr.indexOf('status'), iNote=hdr.indexOf('catatan');
      for(let r=hdrIdx+1;r<aoa.length;r++){
        const row=aoa[r]||[], rawDate=String(row[iDate]||'').trim();
        if(!parseExcelDateCell(rawDate))continue;
        const paid=parseExcelNumCell(row[iPaid]);
        if(paid<=0)continue;
        const profitAtPayment=parseExcelNumCell(row[iLaba])||roundRp(paid/0.025);
        zakatHistory.push({id:nextId(),date:rawDate,profitAtPayment,zakatPaid:paid,cancelled:/batal/i.test(String(row[iStat]||'')),note:String(row[iNote]||'').trim()});
      }
    }
  }

  // 4. Buku Piutang
  const receivables=[];
  const sPiu=findSheet('Buku Piutang');
  if(sPiu){
    const aoa=getRows(sPiu);
    const hdrIdx=aoa.findIndex(r=>r.some(c=>normCol(c).includes('nama peminjam')));
    if(hdrIdx>=0){
      const hdr=aoa[hdrIdx].map(normCol);
      const iName=hdr.findIndex(h=>h.includes('nama peminjam')), iAmt=hdr.findIndex(h=>h.startsWith('nominal piutang')), iPaid=hdr.findIndex(h=>h.startsWith('sudah dibayar')), iStat=hdr.indexOf('status'), iNote=hdr.indexOf('catatan');
      for(let r=hdrIdx+1;r<aoa.length;r++){
        const row=aoa[r]||[], name=String(row[iName]||'').trim();
        if(!name||/^total\b/i.test(name)||/^belum ada data/i.test(name))continue;
        const amount=parseExcelNumCell(row[iAmt]), paid=parseExcelNumCell(row[iPaid]);
        if(amount<=0)continue;
        receivables.push({name,amount,paid_amount:paid,status:/^lunas$/i.test(String(row[iStat]||''))?'paid':(paid>0?'partial':'unpaid'),description:String(row[iNote]||'').trim()});
      }
    }
  }

  // 5. Saldo Awal (Tabel Khusus)
  const openingBalancesImported=[];
  const sOb=findSheet('Saldo Awal');
  if(sOb){
    const aoa=getRows(sOb);
    const hdrIdx=aoa.findIndex(r=>r.some(c=>normCol(c)==='tanggal')&&r.some(c=>normCol(c).startsWith('nominal')));
    if(hdrIdx>=0){
      const hdr=aoa[hdrIdx].map(normCol);
      const iDate=hdr.indexOf('tanggal'), iDesc=hdr.findIndex(h=>h==='keterangan'||h==='deskripsi'), iNom=hdr.findIndex(h=>h.startsWith('nominal'));
      for(let r=hdrIdx+1;r<aoa.length;r++){
        const row=aoa[r]||[], date=parseExcelDateCell(row[iDate]);
        if(!date)continue;
        const amount=parseExcelNumCell(row[iNom]);
        if(amount<=0)continue;
        openingBalancesImported.push({id:nextId(),date,month_key:date.slice(0,7),amount,description:String(row[iDesc]||SALDO_AWAL_CATEGORY_NAME).trim()||SALDO_AWAL_CATEGORY_NAME});
      }
    }
  }

  const expenseCategories=Array.from(catNames).map((name,i)=>({id:nextId()+i,name,sort_order:(i+1)*10}));
  return {app:'alfajri-finance-xlsx-restore',includeServerLock:true,transactions:txs,zakatHistory,expenseCategories,receivables,openingBalances:openingBalancesImported};
}
async function handleImportBackupFile(ev){
  const f=ev?.target?.files?.[0];
  if(!f)return;
  const lower=String(f.name||'').toLowerCase();
  if(lower.endsWith('.xlsx')||lower.endsWith('.xls')){
    try{
      if(typeof XLSX==='undefined')throw new Error('Pustaka Excel belum termuat');
      const buf=await f.arrayBuffer();
      const wb=XLSX.read(new Uint8Array(buf),{type:'array'});
      const payload=parseKasBackupXlsxWorkbook(wb);
      if(!payload.transactions.length&&!payload.zakatHistory.length&&!payload.receivables.length&&!payload.openingBalances.length){
        showToast('Tidak ada data transaksi/zakat/piutang terbaca di file Excel ini');
        return;
      }
      pendingXlsxRestorePayload=payload;
      if($('importDataText'))$('importDataText').value='';
      const srvCount=payload.transactions.filter(isFirebaseUploaded).length;
      setImportXlsxStatus(`Excel siap restore: ${payload.transactions.length} transaksi (${srvCount} SERVER LOCK), ${payload.zakatHistory.length} zakat, ${payload.receivables.length} piutang, ${payload.expenseCategories.length} kategori. Klik Restore Sekarang.`);
      showToast(`File "${f.name}" berhasil dibaca`);
    }catch(e){
      console.warn('Baca XLSX gagal:',e);
      pendingXlsxRestorePayload=null;
      setImportXlsxStatus('');
      showToast('Gagal baca file Excel: '+(e.message||e));
    }
    return;
  }
  const reader=new FileReader();
  reader.onload=()=>{
    pendingXlsxRestorePayload=null;
    setImportXlsxStatus('');
    if($('importDataText'))$('importDataText').value=String(reader.result||'');
    showToast(`File "${f.name}" siap. Klik Restore Sekarang.`);
  };
  reader.onerror=()=>showToast('Gagal membaca file JSON');
  reader.readAsText(f);
}
function hasAnyBackupData(){
  return Boolean(transactions.length||zakatHistory.length||(emergencyFundHistory||[]).length||(goldPurchases||[]).length||(openingBalances||[]).length||(cashDrawerAudits||[]).length||(expenseCategories||[]).length||(receivables||[]).length||(salaryTargets||[]).length);
}
function exportToFile(){
  if(!hasAnyBackupData()){showToast('Data masih kosong');return}
  const payload=getBackupPayload();
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=`rocky_backup_${getLocalDateString()}.json`;a.click();URL.revokeObjectURL(url);closeBackupModal();
  showToast('Backup tersimpan (transaksi + zakat + audit cash fisik + piutang + target gaji + kategori)')
}
function copyToClipboard(){
  if(!hasAnyBackupData()){showToast('Data masih kosong');return}
  const payload=getBackupPayload();
  navigator.clipboard.writeText(JSON.stringify(payload)).then(()=>{closeBackupModal();showToast('Data disalin (transaksi + zakat + audit cash fisik + piutang + target gaji + kategori)')}).catch(()=>showToast('Gagal salin'))
}
async function restoreExpenseCategories(importedCategories){
  if(!Array.isArray(importedCategories)||!importedCategories.length){await ensureDefaultExpenseCategories();await loadExpenseCategories();return 0}
  const seenName=new Set(),seenId=new Set();
  const clean=[];
  importedCategories.forEach((c,i)=>{
    const name=String(c&&c.name||'').trim();if(!name)return;
    const key=name.toLowerCase();if(seenName.has(key))return;seenName.add(key);
    let id=Number(c&&c.id)||Date.now()+i;
    while(seenId.has(id)){id++}seenId.add(id);
    clean.push({
      id,owner_id:OWNER_ID,name,
      sort_order:Number(c&& (c.sort_order ?? c.sortOrder) || ((i+1)*10)),
      created_at:(c&&c.created_at)||new Date().toISOString(),
      updated_at:new Date().toISOString()
    });
  });
  await loadExpenseCategories();
  const existingNames=new Set((expenseCategories||[]).map(c=>String(c.name||'').toLowerCase()));
  const toInsert=clean.filter(c=>!existingNames.has(String(c.name||'').toLowerCase()));
  if(toInsert.length){
    const ins=await supabaseClient.from('expense_categories').insert(toInsert);
    if(ins.error)throw ins.error;
  }
  await ensureDefaultExpenseCategories();
  await loadExpenseCategories();
  return toInsert.length;
}
async function restoreCashDrawerAudits(importedAudits){
  if(!Array.isArray(importedAudits)||!importedAudits.length||!supabaseClient)return 0;
  try{if(!cashDrawerTableReady)await loadCashDrawerAudits();}catch(e){console.warn('Restore audit cash fisik dilewati, tabel belum siap:',e);return 0}
  const map=new Map();
  importedAudits.map(normalizeCashDrawerAudit).forEach((row,i)=>{
    let id=Number(row.id)||Date.now()+i;
    while(map.has(id)){id++}
    map.set(id,{...row,id,owner_id:OWNER_ID});
  });
  const rows=[...map.values()].map(cashDrawerAuditDbRow);
  if(!rows.length)return 0;
  const {error}=await supabaseClient.from(CASH_DRAWER_TABLE).upsert(rows,{onConflict:'id'});
  if(error)throw error;
  await loadCashDrawerAudits();
  return rows.length;
}
/** Memulihkan daftar piutang (receivables) dari file backup JSON. */
async function restoreReceivables(importedReceivables){
  if(!Array.isArray(importedReceivables)||!importedReceivables.length||!supabaseClient)return 0;
  const rows=importedReceivables
    .filter(r=>r&&r.name)
    .map(r=>({
      ...(r.id?{id:Number(r.id)}:{}),
      owner_id:OWNER_ID,
      name:String(r.name||'').trim(),
      description:String(r.description||''),
      amount:Number(r.amount||0),
      paid_amount:Number(r.paid_amount||0),
      status:String(r.status||'unpaid'),
      is_auto:Boolean(r.is_auto),
      auto_month_key:r.auto_month_key||null
    }));
  if(!rows.length)return 0;
  const withId=rows.filter(r=>r.id);
  const withoutId=rows.filter(r=>!r.id);
  if(withId.length){
    const {error}=await supabaseClient.from('receivables').upsert(withId,{onConflict:'id'});
    if(error)throw error;
  }
  if(withoutId.length){
    const {error}=await supabaseClient.from('receivables').insert(withoutId);
    if(error)throw error;
  }
  await loadReceivables();
  return rows.length;
}
/** Memulihkan daftar target gaji (salary_targets) dari file backup JSON. */
async function restoreSalaryTargets(importedTargets){
  if(!Array.isArray(importedTargets)||!importedTargets.length||!supabaseClient)return 0;
  const rows=importedTargets
    .filter(s=>s&&s.month_key)
    .map(s=>({
      owner_id:OWNER_ID,
      month_key:String(s.month_key).slice(0,7),
      target_amount:Math.round(Number(s.target_amount||0)),
      bonus_saved:Math.round(Number(s.bonus_saved||0)),
      updated_at:new Date().toISOString()
    }));
  if(!rows.length)return 0;
  const {error}=await supabaseClient.from('salary_targets').upsert(rows,{onConflict:'owner_id,month_key'});
  if(error)throw error;
  await loadSalaryTargets();
  return rows.length;
}
async function restoreOpeningBalances(importedList){
  if(!Array.isArray(importedList)||!importedList.length||!supabaseClient)return 0;
  if(!openingBalanceTableReady){try{await loadOpeningBalances();}catch(_){}}
  if(!openingBalanceTableReady)return 0;
  let count=0;
  for(const raw of importedList){
    const norm=normalizeOpeningBalanceRecord(raw);
    if(norm.amount<=0)continue;
    const exists=(openingBalances||[]).some(x=>Number(x.id)===Number(norm.id));
    if(exists)continue;
    try{
      await insertOpeningBalanceEntry(norm);
      count++;
    }catch(e){console.warn('Restore opening balance info:',e);}
  }
  return count;
}
async function importFromText(){try{const raw=($('importDataText')?.value||'').trim();let rawParsed=null;if(pendingXlsxRestorePayload&&!raw){rawParsed=pendingXlsxRestorePayload;}else{if(!raw){showToast('Pilih file JSON/XLSX atau tempel data terlebih dahulu');return}rawParsed=JSON.parse(raw);}
  const parsed=(rawParsed&&rawParsed.backup&&typeof rawParsed.backup==='object')?rawParsed.backup:((rawParsed&&rawParsed.data&&typeof rawParsed.data==='object'&&!Array.isArray(rawParsed.transactions))?rawParsed.data:rawParsed);
  const stripOfflineTxFields=(r={})=>{
    const {
      importedToOfflineAt, importedToOfflineAtMs, offlineImportSource, sourceReadActive,
      sourceLastSeenAt, sourceLastSeenAtMs, sourceInactiveReason, sourceInactiveAt, sourceInactiveAtMs,
      offlineSnapshotMonthKey, _offlineSnapshotMonthKey, syncedFromAdminDirectAt, syncedFromAdminDirectAtMs,
      docId, firestoreId, _docId, source, ...clean
    } = r || {};
    return clean;
  };
  const crossKasmTx=Array.isArray(parsed?.kasm_expenses)||Array.isArray(parsed?.kasm_debts)||Array.isArray(parsed?.kasm_incomes)
    ? [...(Array.isArray(parsed.kasm_expenses)?parsed.kasm_expenses:[]),...(Array.isArray(parsed.kasm_debts)?parsed.kasm_debts:[]),...(Array.isArray(parsed.kasm_incomes)?parsed.kasm_incomes:[])].map(stripOfflineTxFields)
    : null;
  const includeServerLock=Boolean((parsed&&(parsed.includeServerLock===true||parsed.app==='alfajri-finance'||(Array.isArray(parsed.transactions)&&parsed.transactions.some(isFirebaseUploaded))))||(crossKasmTx&&crossKasmTx.some(isFirebaseUploaded)));
  // Support format baru {transactions,zakatHistory,expenseCategories,receivables,salaryTargets,openingBalances,autoDebitSettings}, lintas Desktop/Laporan (kasm_*), Excel XLSX parser, dan format lama array transaksi langsung.
  let importedTx=[], importedZakat=[], importedEmergency=[], importedGold=[], importedOpening=[], importedCategories=[], importedCashDrawer=[], importedReceivables=[], importedSalaryTargets=[], importedAutoDebit=null;
  if(Array.isArray(parsed)){
    importedTx=parsed;
  } else if(parsed&&typeof parsed==='object'&&(crossKasmTx||Array.isArray(parsed.transactions)||Array.isArray(parsed.zakatHistory)||Array.isArray(parsed.emergencyFundHistory)||Array.isArray(parsed.emergencyFundEntries)||Array.isArray(parsed.goldPurchases)||Array.isArray(parsed.openingBalances)||Array.isArray(parsed.expenseCategories)||Array.isArray(parsed.cashDrawerAudits)||Array.isArray(parsed.receivables)||Array.isArray(parsed.salaryTargets)||(parsed.autoDebitSettings&&typeof parsed.autoDebitSettings==='object')||Array.isArray(parsed.kasm_receivables)||Array.isArray(parsed.kasm_emergency_entries)||Array.isArray(parsed.kasm_gold_purchases))){
    importedTx=crossKasmTx||(Array.isArray(parsed.transactions)?parsed.transactions:[]);
    importedZakat=Array.isArray(parsed.zakatHistory)?parsed.zakatHistory:[];
    importedEmergency=Array.isArray(parsed.emergencyFundEntries)?parsed.emergencyFundEntries:(Array.isArray(parsed.emergencyFundHistory)?parsed.emergencyFundHistory:(Array.isArray(parsed.kasm_emergency_entries)?parsed.kasm_emergency_entries.map(stripOfflineTxFields):[]));
    importedGold=Array.isArray(parsed.goldPurchases)?parsed.goldPurchases:(Array.isArray(parsed.kasm_gold_purchases)?parsed.kasm_gold_purchases.map(stripOfflineTxFields):[]);
    importedOpening=Array.isArray(parsed.openingBalances)?parsed.openingBalances:[];
    importedCategories=Array.isArray(parsed.expenseCategories)?parsed.expenseCategories:[];
    importedCashDrawer=Array.isArray(parsed.cashDrawerAudits)?parsed.cashDrawerAudits:[];
    importedReceivables=Array.isArray(parsed.receivables)?parsed.receivables:(Array.isArray(parsed.kasm_receivables)?parsed.kasm_receivables.map(stripOfflineTxFields):[]);
    importedSalaryTargets=Array.isArray(parsed.salaryTargets)?parsed.salaryTargets:[];
    importedAutoDebit=(parsed.autoDebitSettings&&typeof parsed.autoDebitSettings==='object')?parsed.autoDebitSettings:null;
  } else throw new Error('format');
  const seenTxIds=new Set();
  importedTx=importedTx.map((t,idx)=>{
    let id=Number(t&&t.id);
    if(!Number.isFinite(id)||id<=0) id=Date.now()+idx;
    while(seenTxIds.has(id)) id++;
    seenTxIds.add(id);
    const type=(t&&t.type)||'expense';
    const desc=String((t&&(t.description??t.note??t.category_name))||(type==='income'?'Pemasukan':'Pengeluaran')).trim()||(type==='income'?'Pemasukan':'Pengeluaran');
    return {...t,id,date:String(t?.date||'').slice(0,10),description:desc,amount:Number(t?.amount||0),type};
  });
  const ok=importedTx.every(i=>i.id&&/^\d{4}-\d{2}-\d{2}$/.test(i.date)&&Number.isFinite(Number(i.amount))&&(i.type==='income'||i.type==='expense'||i.type===DEBT_IN_TYPE||i.type===DEBT_PAY_TYPE));
  if(!ok)throw new Error('format');
  if(!confirm(`Restore ${importedTx.length} transaksi${importedZakat.length?` + ${importedZakat.length} zakat`:''}${importedReceivables.length?` + ${importedReceivables.length} piutang`:''} ke Kas Pribadi?\n\nPERHATIAN: Transaksi manual aktif di Kas Pribadi akan diganti mengikuti isi file backup ini (SERVER LOCK, Auto-QRIS, Dana Darurat, Emas, & hutang belum lunas tetap aman).\n\nLanjutkan verifikasi PIN?`))return;
  openPasswordModal(async()=>{
    try{
      const catCount=await restoreExpenseCategories(importedCategories);
      await importTransactions(importedTx,{includeServerLock});
      if(importedZakat.length){
        const existingZ=getZakatHistory();
        const seenZ=new Set(existingZ.map(z=>`${String(z.date||'').slice(0,16)}|${roundRp(z.zakatPaid)}`));
        const extraZ=importedZakat.filter(z=>!seenZ.has(`${String(z.date||'').slice(0,16)}|${roundRp(z.zakatPaid)}`));
        if(extraZ.length)await saveZakatHistory([...existingZ,...extraZ]);
      }
      if(importedEmergency.length){await saveEmergencyFundHistory(importedEmergency);}
      if(importedGold.length&&goldTableReady){
        for(const gr of importedGold){
          const norm=normalizeGoldRecord(gr);
          if(!(goldPurchases||[]).some(x=>Number(x.id)===Number(norm.id))&&norm.gram>0){
            try{await insertGoldPurchaseEntry(norm);}catch(e){}
          }
        }
      }
      const cashDrawerCount=await restoreCashDrawerAudits(importedCashDrawer);
      let recCount=0;
      if(importedReceivables.length){
        const existingRec=new Set((receivables||[]).map(r=>`${String(r.name||'').trim().toLowerCase()}|${Math.round(Number(r.amount||0))}`));
        const missingRec=importedReceivables.filter(r=>!existingRec.has(`${String(r.name||'').trim().toLowerCase()}|${Math.round(Number(r.amount||0))}`));
        recCount=await restoreReceivables(missingRec);
      }
      const salCount=await restoreSalaryTargets(importedSalaryTargets);
      const obCount=await restoreOpeningBalances(importedOpening);
      let adRestored=false;
      if(importedAutoDebit){
        try{
          autoDebitSettings={
            enabled:!!importedAutoDebit.enabled,
            amount:Math.max(0,Math.round(Number(importedAutoDebit.amount||0))),
            last_run_date:importedAutoDebit.last_run_date||null
          };
          await persistAutoDebitSettings();
          adRestored=true;
        }catch(e){console.warn('Restore auto_debit_settings info:',e);}
      }
      await Promise.all([loadTransactions(),loadZakatHistory(),loadEmergencyFundHistory(),loadGoldPurchases(),loadOpeningBalances().catch(()=>{})]);try{await loadCashDrawerAudits();}catch(e){}try{await loadReceivables();}catch(e){}try{await loadSalaryTargets();}catch(e){}try{await loadAutoDebitSettings();}catch(e){}await loadExpenseCategories();await migrateLegacyExpenseCategories();
      renderCategorySelects();render();closeImportModal();
      showToast('Restore berhasil'+(importedTx.length?` · ${importedTx.length} trx`:``)+(obCount?` · ${obCount} saldo awal`:``)+(importedZakat.length?` · ${importedZakat.length} zakat`:``)+(recCount?` · ${recCount} piutang`:``)+(salCount?` · ${salCount} target gaji`:``)+(adRestored?` · auto debet`:``)+(catCount?` · ${catCount} kategori`:``))
    }catch(e){console.warn('Restore gagal:',e);showToast('Restore gagal: '+(e?.message||'cek koneksi/database'))}
  },'Masukkan PIN Kas Pribadi untuk restore data');
}catch(e){console.warn('Import gagal:',e);showToast('Format JSON/XLSX salah atau restore gagal')}}
function showToast(message,duration=2600){const old=document.querySelector('.toast');if(old)old.remove();const t=document.createElement('div');t.className='toast';t.textContent=message;document.body.appendChild(t);setTimeout(()=>t.remove(),duration)}

// =====================================================
// HUTANG UANG
// Pinjaman dan bayar pokok hanya mengubah cash + sisa hutang.
// Tidak masuk pendapatan, pengeluaran, laba, atau zakat.
// =====================================================
const DEBT_IN_TYPE='debt_in';
const DEBT_PAY_TYPE='debt_pay';
const DEBT_IN_PREFIX='[HUTANG:PINJAM] ';
const DEBT_PAY_PREFIX='[HUTANG:BAYAR] ';
let currentDebtMode='borrow';

function isPiutangPaymentTx(t={}){return String(t?.description||'').startsWith('[PELUNASAN PIUTANG]')}
function isPiutangExpenseTx(t={}){return t?.type==='expense'&&String(t?.description||'').startsWith('[PIUTANG]')}
function isDebtIn(t){return t&&t.type===DEBT_IN_TYPE}
function isDebtPay(t){return t&&t.type===DEBT_PAY_TYPE}
function isDebtTx(t){return isDebtIn(t)||isDebtPay(t)}
function isBusinessExpense(t){return !!(t&&t.type==='expense'&&!isCashOut(t)&&!isEmergencyFundedTx(t)&&!isStockPurchaseTx(t))}
function cleanDebtDesc(desc){return String(desc||'').replace(/^\[HUTANG:(?:PINJAM|BAYAR)\]\s*/,'')}
function buildDebtDesc(prefix,party,note){
  const name=String(party||'').trim()||'Hutang uang';
  const extra=String(note||'').trim();
  return `${prefix}${name}${extra?` - ${extra}`:''}`;
}
function getDebtSummary(rows=transactions){
  const today=getLocalDateString();
  const debtRows=(rows||[]).filter(isDebtTx);
  const borrowed=debtRows.filter(isDebtIn).reduce((s,t)=>s+Number(t.amount||0),0);
  const paid=debtRows.filter(isDebtPay).reduce((s,t)=>s+Number(t.amount||0),0);
  const todayBorrowed=debtRows.filter(t=>isDebtIn(t)&&t.date===today).reduce((s,t)=>s+Number(t.amount||0),0);
  const todayPaid=debtRows.filter(t=>isDebtPay(t)&&t.date===today).reduce((s,t)=>s+Number(t.amount||0),0);
  
  const map = {};
  debtRows.forEach(t => {
    let cleaned = String(t.description || '').replace(/^\[HUTANG:(?:PINJAM|BAYAR)\]\s*/, '');
    let parts = cleaned.split(' - ');
    let nameRaw = parts[0].trim();
    if (!nameRaw) nameRaw = 'Lainnya';
    let nameKey = nameRaw.toLowerCase();
    if (!map[nameKey]) map[nameKey] = { name: nameRaw, borrowed: 0, paid: 0 };
    if (isDebtIn(t)) map[nameKey].borrowed += Number(t.amount||0);
    if (isDebtPay(t)) map[nameKey].paid += Number(t.amount||0);
  });
  const persons = Object.values(map).map(p => ({
    name: p.name,
    borrowed: p.borrowed,
    paid: p.paid,
    active: Math.max(0, p.borrowed - p.paid)
  })).sort((a,b) => b.active - a.active);

  return {rows:debtRows,borrowed,paid,active:Math.max(0,borrowed-paid),todayBorrowed,todayPaid,todayNet:todayBorrowed-todayPaid, persons};
}
function openDebtBorrowModal() {
  if($('debtBorrowDate')) $('debtBorrowDate').value = getLocalDateString();
  if($('debtBorrowParty')) $('debtBorrowParty').value = '';
  if($('debtBorrowNote')) $('debtBorrowNote').value = '';
  if($('debtBorrowAmount')) $('debtBorrowAmount').value = '';
  if($('debtBorrowPreview')) $('debtBorrowPreview').innerText = '';
  if($('debtBorrowModal')) $('debtBorrowModal').classList.remove('hidden');
  setTimeout(() => { if($('debtBorrowParty')) $('debtBorrowParty').focus(); }, 80);
}
function closeDebtBorrowModal() {
  if($('debtBorrowModal')) $('debtBorrowModal').classList.add('hidden');
}
function handleDebtBorrowPreview(input) {
  const val = getActualAmount(input.value);
  if($('debtBorrowPreview')) $('debtBorrowPreview').innerText = val > 0 ? formatRupiah(val) : '';
}
async function saveDebtBorrowSimple() {
  const date = String($('debtBorrowDate')?.value || getLocalDateString()).slice(0, 10);
  const party = String($('debtBorrowParty')?.value || '').trim();
  const note = String($('debtBorrowNote')?.value || '').trim();
  const amount = getActualAmount($('debtBorrowAmount')?.value || '');
  
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)) return showToast('Tanggal hutang tidak valid');
  if(!party) return showToast('Nama orang tidak boleh kosong');
  if(!amount || amount <= 0) return showToast('Nominal hutang tidak valid');

  const btn = event.currentTarget;
  const oldText = btn.innerText;
  btn.innerText = 'Menyimpan...';
  btn.disabled = true;

  try {
    await saveTransaction({
      id: Date.now(),
      date,
      description: buildDebtDesc(DEBT_IN_PREFIX, party, note),
      amount,
      type: DEBT_IN_TYPE
    });
    showToast('Pinjaman uang tersimpan');
    closeDebtBorrowModal();
    await loadTransactions();
    render();
  } catch(e) {
    showToast('Gagal simpan pinjaman: ' + e.message);
  } finally {
    btn.innerText = oldText;
    btn.disabled = false;
  }
}

function openDebtModal(){
  renderDebtSummary();
  $('debtModal').classList.remove('hidden');
}
function closeDebtModal(){$('debtModal').classList.add('hidden')}
function renderDebtHistoryList(){
  const summary=getDebtSummary();
  const rows=summary.rows.slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||((Number(b.id)||0)-(Number(a.id)||0)));
  const list=$('debtHistoryList'),count=$('debtHistoryCount');
  if(count)count.innerText=`${rows.length} data`;
  if(!list)return;
  if(!rows.length){list.innerHTML='<div class="empty">Belum ada hutang</div>';return;}
  list.innerHTML=rows.slice(0,80).map(t=>{
    const incoming=isDebtIn(t),color=incoming?'#92400e':'#15803d',label=incoming?'Pinjam':'Bayar';
    const sign=incoming?'+':'-';
    return `<div class="debt-list-item"><div style="min-width:0;flex:1"><b style="font-size:13px;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(cleanDebtDesc(t.description)||label)}</b><small style="color:var(--muted)">${t.date} · ${label}</small></div><b class="num" style="font-size:13px;color:${color};white-space:nowrap">${sign}${formatRupiah(t.amount).replace('Rp','')}</b><button class="x" onclick="deleteDebtWithPin(${t.id})">×</button></div>`;
  }).join('')+(rows.length>80?`<div class="empty">Ditampilkan 80 dari ${rows.length} data</div>`:'');
}
function renderDebtSummary(){
  const s=getDebtSummary();
  const setText=(id,val)=>{const el=$(id);if(el)el.innerText=formatRupiah(val)};
  setText('debtActiveTotal',s.active);
  setText('debtTotalBorrowed',s.borrowed);
  setText('debtTotalPaid',s.paid);
  setText('debtTotalUnpaid',s.active);
  setText('debtModalActiveTotal',s.active);
  setText('debtModalBorrowed',s.borrowed);
  setText('debtModalPaid',s.paid);
  const info=$('debtTodayInfo');
  if(info)info.innerText=s.active>0?`Belum dibayar: ${formatRupiah(s.active)}`:'Hutang lunas';
  
  const unpaidPersons = (s.persons||[]).filter(p => p.active > 0);
  if ($('debtPersonListCount')) $('debtPersonListCount').innerText = `${unpaidPersons.length} data aktif`;
  const list = $('debtPersonList');
  if (list) {
    if (!unpaidPersons.length) {
      list.innerHTML = '<div class="empty" style="color:#92400e">Belum ada hutang aktif</div>';
    } else {
      list.innerHTML = unpaidPersons.map(p => {
        const pct = Math.min(100, Math.round((p.paid / p.borrowed) * 100)) || 0;
        return `
          <div class="card" style="margin-bottom:7px; padding:10px 12px">
            <div style="display:flex; justify-content:space-between; align-items:baseline; gap:10px">
              <b style="font-size:13px; color:var(--ink); text-transform:capitalize">${escapeHtml(p.name)}</b>
              <b class="num" style="font-size:14px; color:#92400e; white-space:nowrap">${formatRupiah(p.active)}</b>
            </div>
            <div style="font-size:10px; color:var(--muted); font-weight:600; margin-top:1px">Sisa dari pinjaman ${formatRupiah(p.borrowed)}</div>
            <div class="progressbar" style="height:4px; margin-top:6px"><span style="width:${pct}%"></span></div>
            <div style="display:flex; justify-content:space-between; align-items:center; margin-top:6px">
              <span style="font-size:10px; color:var(--muted); font-weight:600">Terbayar ${formatRupiah(p.paid)} (${pct}%)</span>
              <button class="btn secondary" style="width:auto; min-height:0 !important; height:auto; padding:3px 10px !important; font-size:10.5px; border-radius:6px !important" onclick="openDebtPaymentModal('${escapeHtml(p.name)}', ${p.active})">Bayar</button>
            </div>
          </div>
        `;
      }).join('');
    }
  }
  renderDebtHistoryList();
}



function openDebtPaymentModal(name, active) {
  if($('debtPaymentName')) $('debtPaymentName').innerText = name;
  if($('debtPaymentRemain')) $('debtPaymentRemain').innerText = formatRupiah(active);
  if($('debtPaymentPersonName')) $('debtPaymentPersonName').value = name;
  if($('debtPaymentAmount')) $('debtPaymentAmount').value = '';
  if($('debtPaymentPreview')) $('debtPaymentPreview').innerText = '';
  if($('debtPaymentModal')) $('debtPaymentModal').classList.remove('hidden');
}
function closeDebtPaymentModal() {
  if($('debtPaymentModal')) $('debtPaymentModal').classList.add('hidden');
}
function handleDebtPaymentPreview(input) {
  const val = Number(input.value) || 0;
  if($('debtPaymentPreview')) $('debtPaymentPreview').innerText = val > 0 ? formatRupiah(val) : '';
}
async function saveDebtPaymentSimple() {
  const name = $('debtPaymentPersonName').value.trim();
  const amt = Number($('debtPaymentAmount').value) || 0;
  if (!name || amt <= 0) return showToast('Nominal tidak valid');
  
  const txDesc = `[HUTANG:BAYAR] ${name}`;
  const txPayload = {
    id: Date.now(),
    owner_id: OWNER_ID,
    date: getLocalDateString(),
    description: txDesc,
    amount: amt,
    type: DEBT_PAY_TYPE
  };
  
  const btn = event.currentTarget;
  const oldText = btn.innerText;
  btn.innerText = 'Menyimpan...';
  btn.disabled = true;
  
  try {
    await saveTransaction(txPayload);
    showToast('Pembayaran dicatat & saldo berkurang');
    closeDebtPaymentModal();
    await loadTransactions();
    render();
  } catch (e) {
    showToast('Gagal simpan pembayaran: ' + e.message);
  } finally {
    btn.innerText = oldText;
    btn.disabled = false;
  }
}

function deleteDebtWithPin(id){
  closeDebtModal();
  setTimeout(()=>{
    openPasswordModal(async()=>{
      try{
        await deleteTransactionFromDB(id);
        await loadTransactions();
        render();
        showToast('Data hutang dihapus');
      }catch(e){showToast('Gagal hapus hutang: '+e.message)}
      setTimeout(()=>{openDebtModal('list')},200);
    });
  },200);
}

// =====================================================
// PENGELUARAN OPERASIONAL TOKO
// Ditandai dengan prefix [OPS] di deskripsi.
// Mengurangi "Pendapatan Hari Ini" di Home, tapi
// tetap dihitung sebagai pengeluaran biasa di Riwayat.
// =====================================================
const OPS_PREFIX='[OPS] ';
function isOpsExpense(t){return !!(t&&t.type==='expense'&&!isEmergencyFundedTx(t)&&!isLaciFundedTx(t)&&!isStockPurchaseTx(t)&&String(t.description||'').startsWith(OPS_PREFIX))}
function handleOpsAmountPreview(input){$('opsAmountPreview').innerText=input.value?formatRupiah(getActualAmount(input.value)):''}
function openOpsModal(){
  $('opsDesc').value='';$('opsAmount').value='';$('opsAmountPreview').innerText='';
  renderOpsTodayList();
  $('opsModal').classList.remove('hidden');
  setTimeout(()=>$('opsDesc').focus(),80);
}
function closeOpsModal(){$('opsModal').classList.add('hidden')}
function renderOpsTodayList(){
  const today=getLocalDateString();
  const rows=(transactions||[]).filter(t=>isOpsExpense(t)&&t.date===today);
  rows.sort((a,b)=>Number(b.id||0)-Number(a.id||0));
  const total=rows.reduce((s,t)=>s+Number(t.amount||0),0);
  const te=$('opsTodayTotal');if(te)te.innerText=formatRupiah(total);
  const list=$('opsTodayList');if(!list)return;
  if(!rows.length){list.innerHTML='<div class="empty">Belum ada operasional hari ini</div>';}
  else{
    list.innerHTML=rows.map(t=>`<div class="ops-list-item"><div style="min-width:0;flex:1"><b style="font-size:13px;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(String(t.description||'').replace(OPS_PREFIX,''))}</b><small style="color:var(--muted)">${t.date}</small></div><b class="num red" style="font-size:13px;white-space:nowrap">-${formatRupiah(t.amount).replace('Rp','')}</b><div class="ops-item-actions"><button type="button" class="mini-btn ops-move-btn" onclick="openEditExpenseMetaModal(${Number(t.id)},{fromOpsModal:true})" title="Pindah ke kategori lain (tetap potong laci)">Pindah</button><button class="x" onclick="deleteOpsWithPin(${t.id})">×</button></div></div>`).join('');
  }
  const movedWrap=$('opsMovedTodayWrap'),movedList=$('opsMovedTodayList'),movedTotalEl=$('opsMovedTodayTotal');
  const movedRows=(transactions||[]).filter(t=>(isLaciFundedTx(t)||isStockPurchaseLaciTx(t))&&t.date===today);
  movedRows.sort((a,b)=>Number(b.id||0)-Number(a.id||0));
  if(movedWrap)movedWrap.classList.toggle('hidden',!movedRows.length);
  if(movedTotalEl)movedTotalEl.innerText=formatRupiah(movedRows.reduce((s,t)=>s+Number(t.amount||0),0));
  if(movedList){
    movedList.innerHTML=movedRows.map(t=>{
      const isStock=isStockPurchaseLaciTx(t);
      const desc=isStock?cleanStockPurchaseDesc(t.description):cleanLaciFundedDesc(t.description);
      const catLabel=isStock?STOCK_PURCHASE_CATEGORY_NAME:(getExpenseCategoryName(t)||DEFAULT_CATEGORY_NAME);
      return `<div class="ops-list-item" style="background:#faf5ff;border-color:#e9d5ff"><div style="min-width:0;flex:1"><b style="font-size:13px;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(desc)}</b><small style="color:#6d28d9;font-weight:700">${escapeHtml(catLabel)} · Uang Laci</small></div><b class="num" style="font-size:13px;color:#6d28d9;white-space:nowrap">-${formatRupiah(t.amount).replace('Rp','')}</b><div class="ops-item-actions"><button type="button" class="mini-btn ops-move-btn" onclick="openEditExpenseMetaModal(${Number(t.id)},{fromOpsModal:true})" title="Ubah kategori (tetap potong laci)">Ubah</button></div></div>`;
    }).join('');
  }
}
function deleteOpsWithPin(id){
  closeOpsModal();
  setTimeout(()=>{
    openPasswordModal(async()=>{
      try{
        await deleteTransactionFromDB(id);
        await loadTransactions();
        render();renderCashFisik();
        showToast('Operasional dihapus');
      }catch(e){showToast('Gagal hapus: '+e.message)}
      setTimeout(()=>{openOpsModal();},200);
    });
  },200);
}
async function addOpsExpense(){
  const rawDesc=$('opsDesc').value.trim();
  const amount=getActualAmount($('opsAmount').value);
  if(!rawDesc){showToast('Isi deskripsi operasional');return}
  if(!amount||amount<=0){showToast('Nominal tidak valid');return}
  const cleanDesc=stripExpenseSourcePrefixes(rawDesc)||OPS_CATEGORY_NAME;
  const today=getLocalDateString();
  try{
    let cat=getCategoryByName(OPS_CATEGORY_NAME);
    if(!cat&&supabaseClient){
      try{cat=await insertExpenseCategory(OPS_CATEGORY_NAME,2);await loadExpenseCategories();}catch(_){}
    }
    await saveTransaction({
      id:Date.now(),
      date:today,
      description:OPS_PREFIX+cleanDesc,
      amount,
      type:'expense',
      category_id:cat?Number(cat.id):null,
      category_name:cat?cat.name:OPS_CATEGORY_NAME
    });
    await loadTransactions();
    render();renderCashFisik();
    if(currentPage==='laporan')renderFinanceReport();
    renderOpsTodayList();
    $('opsDesc').value='';$('opsAmount').value='';$('opsAmountPreview').innerText='';
    showToast('Operasional toko tersimpan (potong laci)');
  }catch(e){showToast('Gagal simpan: '+e.message)}
}

// =====================================================
// PINDAH KATEGORI & SUMBER DANA PENGELUARAN
// Memungkinkan [OPS] dari Staff dipindah ke kategori pribadi (Kebutuhan Rumah, Pribadi, dll)
// dengan tetap memakai sumber dana Cash Laci Toko ([SUMBER:LACI]).
// Operasional yang dicatat di Kas Pribadi selalu non-laci (main).
// =====================================================
let editingExpenseMetaState=null;
const EDIT_TX_STOCK_LACI_VALUE='__stock_laci__';
function getEditableCategoriesForMove(sourceMode,includeOps=false){
  sortExpenseCategories();
  const blocked=new Set([
    ZAKAT_CATEGORY_NAME.toLowerCase(),
    EMERGENCY_CATEGORY_NAME.toLowerCase(),
    GOLD_CATEGORY_NAME.toLowerCase(),
    CASH_DRAWER_MINUS_CATEGORY_NAME.toLowerCase(),
    CASH_DRAWER_PLUS_CATEGORY_NAME.toLowerCase()
  ]);
  const list=(expenseCategories||[]).filter(c=>!blocked.has(String(c.name||'').trim().toLowerCase()));
  if(includeOps||sourceMode==='ops'||sourceMode==='main')return list;
  const nonOps=list.filter(c=>String(c.name||'').trim().toLowerCase()!==OPS_CATEGORY_NAME.toLowerCase());
  return nonOps.length?nonOps:list;
}
function pickDefaultPersonalCategory(cats){
  const list=Array.isArray(cats)?cats:[];
  const preferred=['kebutuhan rumah','pribadi'];
  for(const name of preferred){
    const hit=list.find(c=>String(c.name||'').trim().toLowerCase()===name);
    if(hit)return hit;
  }
  const custom=list.find(c=>{
    const n=String(c.name||'').trim().toLowerCase();
    return n!==DEFAULT_CATEGORY_NAME.toLowerCase()&&n!==OPS_CATEGORY_NAME.toLowerCase()&&n!==AUTO_DEBIT_CATEGORY_NAME.toLowerCase()&&n!==SALARY_CATEGORY_NAME.toLowerCase();
  });
  return custom||list.find(c=>String(c.name||'').trim().toLowerCase()===DEFAULT_CATEGORY_NAME.toLowerCase())||list[0]||null;
}
function renderEditTxSourceOptions(allowOps){
  const srcEl=$('editTxSource');
  if(!srcEl)return;
  const opts=allowOps
    ?[
        '<option value="laci">Cash Laci Toko (Potong Setoran Kasir, Bukan Ops Toko)</option>',
        '<option value="ops">Operasional Toko [OPS] (Potong Cash Fisik &amp; Setoran Kasir)</option>',
        '<option value="main">Kas Umum / Pribadi (Tidak Potong Laci Toko)</option>',
        '<option value="stock_main">Belanja Barang Toko · Kas Utama (Potong Saldo Bersih, Bukan Pengeluaran)</option>',
        '<option value="stock_laci">Belanja Barang Toko · Cash Laci (Potong Saldo Bersih &amp; Laci, Bukan Pengeluaran)</option>'
      ]
    :[
        '<option value="main">Kas Umum / Pribadi (Tidak Potong Laci Toko)</option>',
        '<option value="laci">Cash Laci Toko (Potong Setoran Kasir, Bukan Ops Toko)</option>',
        '<option value="stock_main">Belanja Barang Toko · Kas Utama (Potong Saldo Bersih, Bukan Pengeluaran)</option>',
        '<option value="stock_laci">Belanja Barang Toko · Cash Laci (Potong Saldo Bersih &amp; Laci, Bukan Pengeluaran)</option>'
      ];
  srcEl.innerHTML=opts.join('');
}
function renderEditTxCategorySelect(selectedId){
  const sel=$('editTxCategory');
  if(!sel)return;
  const isLockedLaci=Boolean(editingExpenseMetaState&&editingExpenseMetaState.lockedLaciMode);
  const includeOpsInCats=Boolean(editingExpenseMetaState&&editingExpenseMetaState.allowReturnToOps);
  const src=isLockedLaci?'laci':($('editTxSource')?$('editTxSource').value:'main');
  const cats=getEditableCategoriesForMove(src,includeOpsInCats);
  if(!cats.length&&!isLockedLaci){sel.innerHTML='<option value="">Belum ada kategori</option>';updateEditTxCategoryHint();return;}
  const current=selectedId!==undefined&&selectedId!==null&&selectedId!==''?String(selectedId):String(sel.value||'');
  const catOptionsHtml=cats.map(c=>`<option value="${c.id}">${escapeHtml(c.name)}</option>`);
  if(isLockedLaci){
    catOptionsHtml.push(`<option value="${EDIT_TX_STOCK_LACI_VALUE}">Belanja Barang Toko (Otomatis Uang Laci · Bukan Pengeluaran)</option>`);
  }
  sel.innerHTML=catOptionsHtml.join('');
  if(!isLockedLaci&&src==='ops'){
    const opsCat=getCategoryByName(OPS_CATEGORY_NAME);
    if(opsCat&&cats.some(c=>String(c.id)===String(opsCat.id)))sel.value=String(opsCat.id);
    updateEditTxCategoryHint();
    return;
  }
  if(isLockedLaci&&current===EDIT_TX_STOCK_LACI_VALUE){
    sel.value=EDIT_TX_STOCK_LACI_VALUE;
  }else if(current&&cats.some(c=>String(c.id)===current)){
    sel.value=current;
  }else{
    const def=pickDefaultPersonalCategory(cats);
    if(def)sel.value=String(def.id);
  }
  updateEditTxCategoryHint();
}
function updateEditTxCategoryHint(){
  const catHint=$('editTxCategoryHint'),sel=$('editTxCategory');
  if(!catHint)return;
  const isLockedLaci=Boolean(editingExpenseMetaState&&editingExpenseMetaState.lockedLaciMode);
  if(!isLockedLaci){
    catHint.innerText='';
    return;
  }
  const val=sel?String(sel.value||''):'';
  if(val===EDIT_TX_STOCK_LACI_VALUE){
    catHint.style.color='#0f766e';
    catHint.innerText='Dipindah ke Belanja Barang Toko · Otomatis pakai Uang Laci (potong Saldo Bersih & Cash Fisik, TIDAK masuk Pengeluaran).';
  }else{
    catHint.style.color='#6d28d9';
    catHint.innerText='Dipindah ke kategori ini di Kas Pribadi · Otomatis tetap potong Cash Fisik & Setoran Kasir (Uang Laci). Tampilan di Staff tetap normal.';
  }
}
function updateEditExpenseSourceUi(){
  const srcEl=$('editTxSource'),hintEl=$('editTxSourceHint'),catWrap=$('editTxCategoryWrap');
  const lockedBox=$('editTxSourceLockedBox'),srcField=$('editTxSourceField'),unlockBtn=$('editTxUnlockSourceBtn');
  const lockedHint=$('editTxSourceLockedHint'),catLabel=$('editTxCategoryLabel');
  const isLockedLaci=Boolean(editingExpenseMetaState&&editingExpenseMetaState.lockedLaciMode);
  if(lockedBox)lockedBox.classList.toggle('hidden',!isLockedLaci);
  if(srcField)srcField.classList.toggle('hidden',isLockedLaci);
  if(isLockedLaci){
    if(catWrap)catWrap.classList.remove('hidden');
    if(catLabel)catLabel.innerText='Pindah ke Kategori';
    if(unlockBtn)unlockBtn.classList.toggle('hidden',!(editingExpenseMetaState&&editingExpenseMetaState.allowUnlockSource));
    if(lockedHint){
      lockedHint.innerText=(editingExpenseMetaState&&editingExpenseMetaState.wasOrigOps)
        ?'Otomatis fix pakai Uang Laci. Staff tetap bisa melihat & menghapus item ini seperti biasa; hanya kategorinya di Kas Pribadi yang berubah.'
        :'Sumber dana dikunci tetap Cash Laci Toko agar potongan laci staff tidak berubah. Tinggal pilih kategori di bawah.';
    }
    updateEditTxCategoryHint();
    return;
  }
  if(catLabel)catLabel.innerText='Kategori Pengeluaran';
  if(!srcEl)return;
  const src=srcEl.value||'main';
  if(catWrap)catWrap.classList.toggle('hidden',src==='ops'||src==='stock_main'||src==='stock_laci');
  if(hintEl){
    if(src==='stock_main'){
      hintEl.style.color='#0f766e';
      hintEl.innerText='Belanja Barang Toko dari Kas Utama: memotong Saldo Bersih, TIDAK masuk Pengeluaran & TIDAK mengganggu Sisa Operasional.';
    }else if(src==='stock_laci'){
      hintEl.style.color='#0f766e';
      hintEl.innerText='Belanja Barang Toko dari Cash Laci: memotong Saldo Bersih & Cash Fisik Hari Ini, TIDAK masuk Pengeluaran.';
    }else if(src==='laci'){
      hintEl.style.color='#6d28d9';
      hintEl.innerText='Tetap memotong Cash Fisik & Setoran Kasir di Admin/Staff, tapi di Kas Pribadi masuk kategori pilihan (bukan Ops Toko).';
    }else if(src==='ops'){
      hintEl.style.color='var(--orange)';
      hintEl.innerText='Tetap sebagai Operasional Toko [OPS] dan memotong Cash Fisik & Setoran Kasir.';
    }else{
      hintEl.style.color='var(--ink2)';
      hintEl.innerText='Hanya memotong Kas Utama / Saldo Bersih Kas Pribadi, TIDAK memotong laci & setoran kasir (termasuk Operasional Toko non-laci).';
    }
  }
  updateEditTxCategoryHint();
}
function unlockEditTxSourceSelector(){
  if(!editingExpenseMetaState||editingExpenseMetaState.wasOps)return;
  editingExpenseMetaState.lockedLaciMode=false;
  const srcEl=$('editTxSource');
  renderEditTxSourceOptions(false);
  if(srcEl)srcEl.value=editingExpenseMetaState.wasStockLaci?'stock_laci':'laci';
  updateEditExpenseSourceUi();
  renderEditTxCategorySelect();
}
function onEditExpenseSourceChange(){
  updateEditExpenseSourceUi();
  renderEditTxCategorySelect();
}
function onEditExpenseCategoryChange(){
  updateEditTxCategoryHint();
}
function openEditExpenseMetaModal(id,opts={}){
  const t=(transactions||[]).find(x=>Number(x.id)===Number(id));
  if(!t){showToast('Transaksi tidak ditemukan');return;}
  if(!canEditExpenseMeta(t)){showToast('Transaksi sistem ini tidak dapat dipindah kategorinya');return;}
  const fromOpsModal=!!opts.fromOpsModal;
  if(fromOpsModal)closeOpsModal();
  const wasOrigOps=String(t.description||'').startsWith(OPS_PREFIX);
  const wasOps=isOpsExpense(t);
  const wasMovedOps=isMovedOpsExpense(t);
  const wasStock=isStockPurchaseTx(t);
  const wasStockLaci=isStockPurchaseLaciTx(t);
  const wasLaci=isLaciFundedTx(t);
  const lockedLaciMode=wasOrigOps||wasOps||wasLaci||wasStockLaci;
  const allowUnlockSource=!wasOrigOps&&!wasOps&&(wasLaci||wasStockLaci);
  const allowReturnToOps=wasMovedOps||(wasOrigOps&&wasStockLaci);
  editingExpenseMetaState={id:Number(t.id),fromOpsModal,wasOrigOps,wasOps,wasMovedOps,wasStock,wasStockLaci,wasLaci,lockedLaciMode,allowUnlockSource,allowReturnToOps};
  const titleEl=$('editTxModalTitle'),infoEl=$('editTxMetaInfo'),descEl=$('editTxDesc'),srcEl=$('editTxSource');
  if(titleEl)titleEl.innerText=wasOps?'Pindah Kategori (Uang Laci)':(wasOrigOps||wasStockLaci||wasLaci?'Ubah Kategori (Uang Laci)':(wasStock?'Ubah Belanja Barang Toko':'Ubah Kategori & Sumber Dana'));
  if(infoEl)infoEl.innerText=`${t.date} · ${formatRupiah(t.amount)}${wasOrigOps?' · Inputan Staff/Ops':''}`;
  if(descEl)descEl.value=stripExpenseSourcePrefixes(cleanFirebaseDesc(t.description));
  renderEditTxSourceOptions(false);
  if(srcEl)srcEl.value=wasStock?(wasStockLaci?'stock_laci':'stock_main'):((wasOrigOps||wasOps||wasLaci)?'laci':'main');
  let initialCatId=t.category_id||'';
  if(!initialCatId&&t.category_name){
    const byName=getCategoryByName(t.category_name);
    if(byName)initialCatId=byName.id;
  }
  const initialCat=getCategoryById(initialCatId);
  const initialIsOps=!!(initialCat&&String(initialCat.name||'').trim().toLowerCase()===OPS_CATEGORY_NAME.toLowerCase());
  if(wasStockLaci&&lockedLaciMode){
    initialCatId=EDIT_TX_STOCK_LACI_VALUE;
  }else if(wasOps||(wasLaci&&initialIsOps)){
    const defPersonal=pickDefaultPersonalCategory(getEditableCategoriesForMove('laci'));
    initialCatId=defPersonal?defPersonal.id:'';
  }
  updateEditExpenseSourceUi();
  renderEditTxCategorySelect(initialCatId);
  const modal=$('editExpenseMetaModal');
  if(modal)modal.classList.remove('hidden');
}
function closeEditExpenseMetaModal(opts={}){
  const modal=$('editExpenseMetaModal');
  if(modal)modal.classList.add('hidden');
  const st=editingExpenseMetaState;
  editingExpenseMetaState=null;
  if(st&&st.fromOpsModal&&opts.reopenOps!==false){
    setTimeout(()=>{openOpsModal();},120);
  }
}
async function saveEditExpenseMeta(){
  if(!editingExpenseMetaState)return;
  const tx=(transactions||[]).find(x=>Number(x.id)===Number(editingExpenseMetaState.id));
  if(!tx){showToast('Transaksi tidak ditemukan');closeEditExpenseMetaModal({reopenOps:false});return;}
  if(!supabaseClient){showToast('Supabase belum aktif');return;}
  const wasOrigOps=Boolean(editingExpenseMetaState.wasOrigOps)||String(tx.description||'').startsWith(OPS_PREFIX);
  const wasOps=isOpsExpense(tx);
  const isLockedLaci=Boolean(editingExpenseMetaState.lockedLaciMode);
  const catVal=$('editTxCategory')?String($('editTxCategory').value||''):'';
  let src=isLockedLaci
    ?(catVal===EDIT_TX_STOCK_LACI_VALUE?'stock_laci':'laci')
    :($('editTxSource')?$('editTxSource').value:'main');
  if((wasOrigOps||wasOps)&&src!=='laci'&&src!=='stock_laci'){
    src='laci';
  }
  if(src==='ops'&&!wasOps){
    showToast('Untuk Operasional Toko potong laci, catat lewat "+ Ops" di Cash Fisik Hari Ini atau aplikasi Staff.',5000);
    return;
  }
  const rawDesc=stripExpenseSourcePrefixes($('editTxDesc')?$('editTxDesc').value:'');
  let nextDesc='',nextCatId=null,nextCatName='';
  if(src==='ops'){
    let opsCat=getCategoryByName(OPS_CATEGORY_NAME);
    if(!opsCat){try{opsCat=await insertExpenseCategory(OPS_CATEGORY_NAME,2);await loadExpenseCategories();}catch(_){}}
    const clean=rawDesc||OPS_CATEGORY_NAME;
    nextDesc=OPS_PREFIX+clean;
    nextCatId=opsCat?Number(opsCat.id):null;
    nextCatName=opsCat?opsCat.name:OPS_CATEGORY_NAME;
  }else if(src==='stock_main'||src==='stock_laci'){
    const clean=rawDesc||STOCK_PURCHASE_CATEGORY_NAME;
    nextDesc=wasOrigOps?(OPS_PREFIX+clean):(src==='stock_laci'?(STOCK_PURCHASE_PREFIX+LACI_FUNDED_PREFIX+clean):(STOCK_PURCHASE_PREFIX+clean));
    nextCatId=null;
    nextCatName=STOCK_PURCHASE_CATEGORY_NAME;
  }else{
    const catId=catVal;
    const cat=getCategoryById(catId)||getDefaultExpenseCategory();
    if(!cat){showToast('Pilih kategori pengeluaran dulu');return;}
    const catLower=String(cat.name||'').trim().toLowerCase();
    if(catLower===ZAKAT_CATEGORY_NAME.toLowerCase()||catLower===EMERGENCY_CATEGORY_NAME.toLowerCase()){
      showToast('Kategori Zakat / Dana Darurat tidak bisa dipilih di sini');
      return;
    }
    if(src==='laci'&&catLower===OPS_CATEGORY_NAME.toLowerCase()&&!wasOrigOps){
      showToast('Operasional Toko potong laci hanya lewat "+ Ops" di Cash Fisik / Staff. Di form ini pilih sumber "Kas Umum / Pribadi".',5500);
      return;
    }
    const clean=rawDesc||cat.name||'Pengeluaran';
    nextDesc=wasOrigOps?(OPS_PREFIX+clean):(src==='laci'?(LACI_FUNDED_PREFIX+clean):clean);
    nextCatId=Number(cat.id);
    nextCatName=cat.name;
  }
  const btn=$('btnSaveEditExpenseMeta');
  if(btn){btn.disabled=true;btn.innerText='Menyimpan...';}
  try{
    const {error}=await supabaseClient
      .from('transactions')
      .update({description:nextDesc,category_id:nextCatId,category_name:nextCatName})
      .eq('owner_id',OWNER_ID)
      .eq('id',Number(tx.id));
    if(error)throw error;
    await loadTransactions();
    render();
    renderCashFisik();
    if(currentPage==='laporan')renderFinanceReport();
    if(currentPage==='laci')renderCashDrawerPage();
    closeEditExpenseMetaModal();
    if(src==='stock_laci')showToast(isLockedLaci?'Dipindah ke Belanja Barang Toko (Otomatis Uang Laci)':'Disimpan sebagai Belanja Barang Toko (Cash Laci Toko)');
    else if(src==='stock_main')showToast('Disimpan sebagai Belanja Barang Toko (Kas Toko)');
    else if(src==='laci')showToast(isLockedLaci?`Dipindah ke ${nextCatName} (Otomatis Uang Laci)`:`Dipindah ke ${nextCatName} (Cash Laci Toko)`);
    else if(src==='ops')showToast('Disimpan sebagai Operasional Toko [OPS]');
    else showToast(`Dipindah ke ${nextCatName} (Kas Umum · tidak potong laci)`);
  }catch(e){
    showToast('Gagal update: '+(e.message||e));
  }finally{
    if(btn){btn.disabled=false;btn.innerText='Simpan';}
  }
}


// =====================================================
// CASH OUT — QRIS / TABUNGAN / LAINNYA
// Mengurangi CASH FISIK hari ini tapi bukan pengeluaran.
// Disimpan dengan prefix [CASHOUT:qris], [CASHOUT:tabungan], dll.
// Type tetap 'expense' tapi DIKECUALIKAN dari semua
// perhitungan laba, zakat, sisa operasional.
// =====================================================
const CASHOUT_PREFIX='[CASHOUT:';
let currentCashOutType='qris';

function isCashOut(t){return t&&t.type==='expense'&&String(t.description||'').startsWith(CASHOUT_PREFIX)}
function getCashOutType(t){
  const m=String(t.description||'').match(/^\[CASHOUT:(\w+)\]/);
  return m?m[1]:'lainnya';
}
function cleanCashOutDesc(desc){return String(desc||'').replace(/^\[CASHOUT:\w+\]\s*/,'').replace(/^\[AUTO-QRIS:[^\]]+\]\s*/,'')}

function setCashOutType(type){
  currentCashOutType=type;
  ['qris','tabungan'].forEach(t=>{
    const el=$('cashout-type-'+t);
    if(el)el.classList.toggle('active',t===type);
  });
}
function handleCashOutPreview(input){$('cashOutAmountPreview').innerText=input.value?formatRupiah(getActualAmount(input.value)):''}
function openCashOutModal(){
  $('cashOutDesc').value='';$('cashOutAmount').value='';$('cashOutAmountPreview').innerText='';
  setCashOutType('qris');
  renderCashOutTodayList();
  renderCashFisik();
  $('cashOutModal').classList.remove('hidden');
  setTimeout(()=>$('cashOutAmount').focus(),80);
}
function closeCashOutModal(){$('cashOutModal').classList.add('hidden')}

function isAutoBonusCashOut(t){
  return isCashOut(t) && getCashOutType(t) === 'bonus';
}

function renderCashOutTodayList(){
  const today=getLocalDateString();
  const rows=(transactions||[]).filter(t=>isCashOut(t)&&t.date===today);
  rows.sort((a,b)=>b.id-a.id);
  const total=rows.reduce((s,t)=>s+Number(t.amount||0),0);
  const te=$('cashOutTodayTotal');if(te)te.innerText=formatRupiah(total);
  const list=$('cashOutTodayList');if(!list)return;
  if(!rows.length){list.innerHTML='<div class="empty" style="font-size:12px;padding:14px;text-align:center;color:#758071">Belum ada QRIS/Tabungan/Bonus hari ini</div>';return;}
  const typeLabel={qris:'QRIS',tabungan:'Tabungan',bonus:'Bonus Kasir',lainnya:'Lainnya'};
  list.innerHTML=rows.map(t=>{
    const tp=getCashOutType(t);
    const desc=cleanCashOutDesc(t.description)||typeLabel[tp]||tp;
    const isBonus=tp==='bonus';
    const locked=isAutoQrisCashOut(t)||isBonus;
    const badgeStyle=isBonus?'background:#dcfce7;color:#059669;border:1px solid #86efac;':(locked?'background:#eef2ff;color:#1d4ed8;border:1px solid #bfdbfe;':'');
    const action=locked
      ? `<span class="cashout-badge ${tp}" style="${badgeStyle}font-size:9px;white-space:nowrap">${isBonus?'🔒 Staff Bonus':'🔒 Staff'}</span>`
      : `<button class="x" style="color:var(--red);font-size:18px;padding:4px 8px" onclick="deleteCashOutWithPin(${t.id})">×</button>`;
    const sub=isAutoQrisCashOut(t)?'QRIS otomatis · hapus dari aplikasi staff':(isBonus?'Persetujuan Admin · Uang laci':t.date);
    return `<div class="cashout-list-item"><div style="min-width:0;flex:1;display:flex;align-items:center;gap:7px"><span class="cashout-badge ${tp}" style="${badgeStyle}">${typeLabel[tp]||tp}</span><div style="min-width:0"><b style="font-size:13px;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(desc)}</b><span style="font-size:10px;color:var(--muted)">${escapeHtml(sub)}</span></div></div><b class="num" style="font-size:14px;color:#2563eb;white-space:nowrap">-${formatRupiah(t.amount).replace('Rp','')}</b>${action}</div>`;
  }).join('');
}


function deleteCashOutWithPin(id){
  const t=(transactions||[]).find(x=>Number(x.id)===Number(id));
  if(t&&isAutoQrisCashOut(t)){
    showToast('QRIS otomatis tidak bisa dihapus di sini. Hapus transaksi aslinya dari aplikasi staff.');
    return;
  }
  if(t&&isAutoBonusCashOut(t)){
    showToast('Penarikan bonus laci dikelola melalui persetujuan Admin.');
    return;
  }
  closeCashOutModal();
  setTimeout(()=>{
    openPasswordModal(async()=>{
      try{
        await deleteTransactionFromDB(id);
        await loadTransactions();
        render();
        renderCashFisik();
        showToast('QRIS/Tabungan dihapus');
      }catch(e){showToast('Gagal hapus: '+e.message)}
      setTimeout(()=>{openCashOutModal();},200);
    });
  },200);
}
async function addCashOut(){
  const type=currentCashOutType||'qris';
  let desc=$('cashOutDesc').value.trim();
  const amount=getActualAmount($('cashOutAmount').value);
  if(!amount||amount<=0){showToast('Nominal tidak valid');return}
  const today=getLocalDateString();
  const fullDesc=`${CASHOUT_PREFIX}${type}] ${desc}`;
  try{
    await saveTransaction({id:Date.now(),date:today,description:fullDesc,amount,type:'expense'});
    await loadTransactions();
    render();
    renderCashOutTodayList();
    $('cashOutDesc').value='';$('cashOutAmount').value='';$('cashOutAmountPreview').innerText='';
    showToast(`${type==='qris'?'QRIS':'Tabungan'} tersimpan`);
  }catch(e){showToast('Gagal simpan: '+e.message)}
}

function getTodayCashOutTotals(){
  const today=getLocalDateString();
  const rows=(transactions||[]).filter(t=>isCashOut(t)&&t.date===today);
  const qris=rows.filter(t=>getCashOutType(t)==='qris').reduce((s,t)=>s+Number(t.amount||0),0);
  const tabungan=rows.filter(t=>getCashOutType(t)==='tabungan').reduce((s,t)=>s+Number(t.amount||0),0);
  const bonusFromTx=rows.filter(t=>getCashOutType(t)==='bonus').reduce((s,t)=>s+Number(t.amount||0),0);
  const bonus=Math.max(bonusFromTx, Number(window.__todayServerPusatBonusWd||0));
  const lainnya=rows.filter(t=>!['qris','tabungan','bonus'].includes(getCashOutType(t))).reduce((s,t)=>s+Number(t.amount||0),0);
  return {qris,tabungan,bonus,lainnya,total:qris+tabungan+bonus+lainnya};
}

// =====================================================
// CEK CASH FISIK HARI INI
// Audit khusus untuk membandingkan cash fisik aplikasi dengan cash fisik hari ini.
// Selisih aktif disimpan sebagai transaksi khusus agar cash fisik, riwayat, laporan,
// dan laba tetap ikut benar tanpa masuk Ops Toko / Omset Staff biasa.
// =====================================================
function isCashDrawerAdjustmentTx(t={}){
  const desc=String(t&&t.description||'');
  const cat=String(t&&t.category_name||'').toLowerCase();
  return !!(t&&desc.startsWith(CASH_DRAWER_ADJ_PREFIX))
    || cat===CASH_DRAWER_MINUS_CATEGORY_NAME.toLowerCase()
    || cat===CASH_DRAWER_PLUS_CATEGORY_NAME.toLowerCase();
}
function getCashDrawerAdjustmentTxAuditId(t={}){
  const m=String(t&&t.description||'').match(/^\[SELISIH_LACI:([^\]]+)\]/);
  return m?String(m[1]):'';
}
function isCashDrawerAdjustmentTxForAudit(t={},auditId){
  return isCashDrawerAdjustmentTx(t)&&String(getCashDrawerAdjustmentTxAuditId(t))===String(auditId);
}
function isCashDrawerMinusTx(t={}){return isCashDrawerAdjustmentTx(t)&&t.type==='expense'}
function isCashDrawerPlusTx(t={}){return isCashDrawerAdjustmentTx(t)&&t.type==='income'}
function cleanCashDrawerAdjustmentDesc(desc){
  return String(desc||'').replace(/^\[SELISIH_LACI:[^\]]+\]\s*/,'').trim();
}
function getCashDrawerAdjustmentTxAmountForDate(date){
  const d=String(date||getLocalDateString()).slice(0,10);
  const latest=getLatestCashDrawerAudit(d);
  if(!latest)return 0;
  return roundRp((transactions||[])
    .filter(t=>String(t&&t.date||'').slice(0,10)===d&&isCashDrawerAdjustmentTxForAudit(t,latest.id))
    .reduce((sum,t)=>sum+(t.type==='income'?Number(t.amount||0):-Number(t.amount||0)),0));
}
function getCashDrawerLegacyAdjustmentForDate(date){
  const d=String(date||getLocalDateString()).slice(0,10);
  const latest=getLatestCashDrawerAudit(d);
  if(!latest||latest.status==='pas'||roundRp(latest.adjustmentAmount)===0)return 0;
  const hasTx=(transactions||[]).some(t=>String(t&&t.date||'').slice(0,10)===d&&isCashDrawerAdjustmentTxForAudit(t,latest.id));
  // Backup/data lama belum punya transaksi Selisih Kas. Fallback ini menjaga angka cash lama tetap aman.
  return hasTx?0:roundRp(latest.adjustmentAmount);
}
function getCashDrawerAppliedAdjustmentForDate(date){
  const d=String(date||getLocalDateString()).slice(0,10);
  return roundRp(getCashDrawerAdjustmentTxAmountForDate(d)+getCashDrawerLegacyAdjustmentForDate(d));
}
async function getCashDrawerMinusCategory(){
  try{
    await loadExpenseCategories();
    let cat=getCategoryByName(CASH_DRAWER_MINUS_CATEGORY_NAME);
    if(!cat){
      try{await insertExpenseCategory(CASH_DRAWER_MINUS_CATEGORY_NAME,6)}catch(e){console.warn('Auto kategori Selisih Kas Minus gagal:',e)}
      await loadExpenseCategories();
      cat=getCategoryByName(CASH_DRAWER_MINUS_CATEGORY_NAME);
    }
    return cat||{id:null,name:CASH_DRAWER_MINUS_CATEGORY_NAME};
  }catch(e){
    console.warn('Kategori Selisih Kas Minus tidak siap, pakai category_name saja:',e);
    return {id:null,name:CASH_DRAWER_MINUS_CATEGORY_NAME};
  }
}
function buildCashDrawerAdjustmentTransaction(audit){
  const r=normalizeCashDrawerAudit(audit);
  const amount=Math.abs(roundRp(r.differenceAmount));
  if(!amount||r.status==='pas')return null;
  const statusLabel=r.status==='minus'?CASH_DRAWER_MINUS_CATEGORY_NAME:CASH_DRAWER_PLUS_CATEGORY_NAME;
  const word=r.status==='minus'?'kurang':'lebih';
  const note=r.note?` · ${r.note}`:'';
  return {
    id:Date.now()+Math.floor(Math.random()*999),
    date:r.dateKey,
    description:`${CASH_DRAWER_ADJ_PREFIX}${r.id}] ${statusLabel} - cash fisik ${word} ${formatRupiah(amount)} · patokan ${formatRupiah(r.baseAmount)} · real ${formatRupiah(r.actualAmount)}${note}`,
    amount,
    type:r.status==='minus'?'expense':'income',
    category_id:null,
    category_name:statusLabel
  };
}
async function deleteCashDrawerAdjustmentTransactionsForDate(date){
  if(!supabaseClient)return 0;
  const d=String(date||getLocalDateString()).slice(0,10);
  const {data,error}=await supabaseClient
    .from('transactions')
    .select('id')
    .eq('owner_id',OWNER_ID)
    .eq('date',d)
    .like('description',CASH_DRAWER_ADJ_PREFIX+'%');
  if(error)throw error;
  const ids=(data||[]).map(x=>Number(x.id)).filter(Boolean);
  if(ids.length){
    const del=await supabaseClient.from('transactions').delete().eq('owner_id',OWNER_ID).in('id',ids);
    if(del.error)throw del.error;
  }
  transactions=(transactions||[]).filter(t=>!(ids.includes(Number(t.id))));
  return ids.length;
}
async function syncCashDrawerAdjustmentTransactionForDate(date){
  if(!supabaseClient)return null;
  const d=String(date||getLocalDateString()).slice(0,10);
  await deleteCashDrawerAdjustmentTransactionsForDate(d);
  const latest=getLatestCashDrawerAudit(d);
  if(!latest||latest.status==='pas'||roundRp(latest.differenceAmount)===0)return null;
  const tx=buildCashDrawerAdjustmentTransaction(latest);
  if(!tx)return null;
  if(tx.type==='expense'){
    const cat=await getCashDrawerMinusCategory();
    tx.category_id=cat&&cat.id?Number(cat.id):null;
    tx.category_name=CASH_DRAWER_MINUS_CATEGORY_NAME;
  }
  await saveTransaction(tx);
  return tx;
}
function getCashDrawerStatus(diff){
  const n=roundRp(diff);
  if(n<0)return 'minus';
  if(n>0)return 'lebih';
  return 'pas';
}
function cashDrawerStatusLabel(status){
  return status==='minus'?'MINUS':(status==='lebih'?'LEBIH':'PAS');
}
function cashDrawerStatusClass(status){
  return status==='minus'?'minus':(status==='lebih'?'lebih':'pas');
}
function formatSignedRupiah(n){
  const x=roundRp(n);
  if(x>0)return '+'+formatRupiah(x);
  if(x<0)return '-'+formatRupiah(Math.abs(x));
  return formatRupiah(0);
}
function normalizeCashDrawerAudit(r={}){
  const diff=roundRp(r.differenceAmount??r.difference_amount??0);
  const status=String(r.status||getCashDrawerStatus(diff)).toLowerCase();
  const dateKey=String(r.dateKey||r.date_key||r.date||getLocalDateString()).slice(0,10);
  return {
    id:Number(r.id)||Date.now(),
    owner_id:r.owner_id||OWNER_ID,
    dateKey,
    baseAmount:roundRp(r.baseAmount??r.base_amount??0),
    expectedAmount:roundRp(r.expectedAmount??r.expected_amount??0),
    actualAmount:roundRp(r.actualAmount??r.actual_amount??0),
    differenceAmount:diff,
    previousAdjustmentAmount:roundRp(r.previousAdjustmentAmount??r.previous_adjustment_amount??0),
    adjustmentAmount:roundRp(r.adjustmentAmount??r.adjustment_amount??0),
    status:['minus','pas','lebih'].includes(status)?status:getCashDrawerStatus(diff),
    note:String(r.note||'').trim(),
    notifyStatus:String(r.notifyStatus||r.notify_status||'pending'),
    notifyResponse:r.notifyResponse||r.notify_response||null,
    createdAt:r.createdAt||r.created_at||new Date().toISOString(),
    updatedAt:r.updatedAt||r.updated_at||r.createdAt||r.created_at||new Date().toISOString()
  };
}
function cashDrawerAuditDbRow(row={}){
  const r=normalizeCashDrawerAudit(row);
  return {
    id:r.id,
    owner_id:OWNER_ID,
    date_key:r.dateKey,
    base_amount:r.baseAmount,
    expected_amount:r.expectedAmount,
    actual_amount:r.actualAmount,
    difference_amount:r.differenceAmount,
    previous_adjustment_amount:r.previousAdjustmentAmount,
    adjustment_amount:r.adjustmentAmount,
    status:r.status,
    note:r.note,
    notify_status:r.notifyStatus,
    notify_response:r.notifyResponse
  };
}
async function loadCashDrawerAudits(){
  await ensureKasArchiveLoaded(false).catch(()=>{});
  const archivedAudits=(kasArchiveBundleCache?.tables?.cash_drawer_audits||[]).map(normalizeCashDrawerAudit);
  if(!supabaseClient){
    cashDrawerAudits=archivedAudits;
    cashDrawerTableReady=false;
    return cashDrawerAudits;
  }
  const {data,error}=await supabaseClient.from(CASH_DRAWER_TABLE).select('*').eq('owner_id',OWNER_ID).order('date_key',{ascending:false}).order('created_at',{ascending:false}).limit(300);
  if(error){
    if(archivedAudits.length){
      cashDrawerAudits=archivedAudits;
      cashDrawerTableReady=true;
      return cashDrawerAudits;
    }
    cashDrawerAudits=[];
    cashDrawerTableReady=false;
    throw error;
  }
  cashDrawerTableReady=true;
  const liveAudits=(data||[]).map(normalizeCashDrawerAudit);
  cashDrawerAudits=window.SamsungArchive
    ? window.SamsungArchive.mergeRows(archivedAudits,liveAudits,'id',{markArchivedOnly:true})
    : liveAudits;
  return cashDrawerAudits;
}
async function insertCashDrawerAudit(row){
  if(!supabaseClient)throw new Error('Supabase belum aktif');
  const {data,error}=await supabaseClient.from(CASH_DRAWER_TABLE).insert(cashDrawerAuditDbRow(row)).select('*').single();
  if(error){cashDrawerTableReady=false;throw error}
  cashDrawerTableReady=true;
  const saved=normalizeCashDrawerAudit(data||row);
  cashDrawerAudits=[saved,...(cashDrawerAudits||[]).filter(x=>Number(x.id)!==Number(saved.id))];
  return saved;
}
async function updateCashDrawerAuditRecord(id,row){
  if(!supabaseClient)throw new Error('Supabase belum aktif');
  const payload=cashDrawerAuditDbRow({...row,id:Number(id)});
  const {data,error}=await supabaseClient.from(CASH_DRAWER_TABLE).update(payload).eq('owner_id',OWNER_ID).eq('id',Number(id)).select('*').single();
  if(error)throw error;
  const saved=normalizeCashDrawerAudit(data||{...row,id:Number(id)});
  cashDrawerAudits=(cashDrawerAudits||[]).map(x=>Number(x.id)===Number(saved.id)?saved:x);
  return saved;
}
async function updateCashDrawerAuditNotify(audit,notifyStatus,notifyResponse){
  const row=normalizeCashDrawerAudit({...audit,notifyStatus,notifyResponse});
  cashDrawerAudits=(cashDrawerAudits||[]).map(x=>Number(x.id)===Number(row.id)?row:x);
  if(!supabaseClient||!cashDrawerTableReady)return row;
  const {error}=await supabaseClient.from(CASH_DRAWER_TABLE).update({
    notify_status:row.notifyStatus,
    notify_response:row.notifyResponse,
    updated_at:new Date().toISOString()
  }).eq('owner_id',OWNER_ID).eq('id',row.id);
  if(error)console.warn('Update status notifikasi audit cash fisik gagal:',error);
  return row;
}
function getCashDrawerAuditsForDate(date=getLocalDateString()){
  const d=String(date||getLocalDateString()).slice(0,10);
  return (cashDrawerAudits||[]).filter(r=>String(r.dateKey||'').slice(0,10)===d).sort((a,b)=>{
    const ta=Date.parse(a.createdAt||'')||Number(a.id)||0;
    const tb=Date.parse(b.createdAt||'')||Number(b.id)||0;
    return tb-ta;
  });
}
function getLatestCashDrawerAudit(date=getLocalDateString()){
  return getCashDrawerAuditsForDate(date)[0]||null;
}
function findCashDrawerAudit(id){
  return (cashDrawerAudits||[]).find(r=>Number(r.id)===Number(id))||null;
}
function getTodayCashFisikData(){
  const today=getLocalDateString();
  const manualIncome=(transactions||[]).filter(t=>t.type==='income'&&t.date===today&&!isFirebaseUploaded(t)).reduce((s,t)=>s+Number(t.amount||0),0);
  const fbTotal=Number(todayFirebaseIncomeTotal||0);
  const opsTotal=(transactions||[]).filter(t=>isOpsExpense(t)&&t.date===today).reduce((s,t)=>s+Number(t.amount||0),0);
  const laciFundedTotal=(transactions||[]).filter(t=>isLaciFundedTx(t)&&t.date===today).reduce((s,t)=>s+Number(t.amount||0),0);
  const stockLaciTotal=(transactions||[]).filter(t=>isStockPurchaseLaciTx(t)&&t.date===today).reduce((s,t)=>s+Number(t.amount||0),0);
  const co=getTodayCashOutTotals();
  const rawBase=roundRp(fbTotal-opsTotal-laciFundedTotal-stockLaciTotal-co.total);
  const baseAmount=Math.max(0,rawBase);
  const latestAudit=getLatestCashDrawerAudit(today);
  const adjustmentAmount=getCashDrawerAppliedAdjustmentForDate(today);
  const cashFisik=Math.max(0,roundRp(baseAmount+adjustmentAmount));
  return {today,manualIncome,fbTotal,opsTotal,laciFundedTotal,stockLaciTotal,co,rawBase,baseAmount,adjustmentAmount,cashFisik,latestAudit};
}
function getCashDrawerModalBasis(){
  const edit=findCashDrawerAudit(cashDrawerEditingId);
  if(edit){
    const baseAmount=roundRp(edit.baseAmount);
    const previousAdjustmentAmount=roundRp(edit.previousAdjustmentAmount);
    return {
      today:edit.dateKey,
      baseAmount,
      adjustmentAmount:previousAdjustmentAmount,
      cashFisik:Math.max(0,roundRp(baseAmount+previousAdjustmentAmount)),
      latestAudit:getLatestCashDrawerAudit(edit.dateKey),
      edit
    };
  }
  return getTodayCashFisikData();
}
function cashDrawerAmountToInputValue(amount){
  const n=Number(amount||0)/1000;
  return Number.isInteger(n)?String(n):String(n.toFixed(3)).replace(/\.?0+$/,'');
}
function cashDrawerNotifyLabel(status,diff){
  const abs=Math.abs(roundRp(diff));
  if(status==='minus')return `Minus ${formatRupiah(abs)}`;
  if(status==='lebih')return `Lebih ${formatRupiah(abs)}`;
  return 'Pas';
}
function cashDrawerNotifyStatusText(status,context='line'){
  const s=String(status||'pending').toLowerCase();
  if(s==='sent')return context==='line'?'notif staff terkirim':'Terkirim';
  if(s==='failed')return context==='line'?'notif staff gagal':'Gagal';
  if(s==='saved_only'||s==='not_sent'||s==='skipped')return context==='line'?'tanpa kirim notif staff':'Tidak dikirim';
  return context==='line'?'notif staff pending':'Pending';
}
function renderCashDrawerHomeStatus(data=getTodayCashFisikData()){
  const latest=data.latestAudit;
  const statusEl=$('cashDrawerStatusLine');
  const adjEl=$('cashDrawerAdjustmentTotal');
  const noteEl=$('cashDrawerLatestNote');
  if(adjEl){
    adjEl.innerText=formatSignedRupiah(data.adjustmentAmount);
    adjEl.style.color=data.adjustmentAmount<0?'var(--red)':(data.adjustmentAmount>0?'var(--green)':'var(--muted)');
  }
  if(!latest){
    if(statusEl){statusEl.className='cash-drawer-status empty';statusEl.innerText='Belum dicek hari ini';}
    if(noteEl)noteEl.innerText='Input cash fisik hari ini untuk tahu minus, pas, atau lebih.';
    return;
  }
  const cls=cashDrawerStatusClass(latest.status);
  if(statusEl){
    statusEl.className='cash-drawer-status '+cls;
    statusEl.innerText=`Status Cash Fisik: ${cashDrawerNotifyLabel(latest.status,latest.differenceAmount)}`;
  }
  if(noteEl){
    let time='';
    try{time=new Date(latest.createdAt).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Jakarta'});}catch(e){}
    const notif=cashDrawerNotifyStatusText(latest.notifyStatus,'line');
    const note=latest.note?` - ${latest.note}`:'';
    noteEl.innerText=`${time||latest.dateKey} - Aplikasi ${formatRupiah(latest.expectedAmount)}, cash fisik ${formatRupiah(latest.actualAmount)} - ${notif}${note}`;
  }
}
function getCashDrawerActualInput(){
  const input=$('cashDrawerActualAmount');
  const raw=String(input&&input.value||'').trim();
  if(raw==='')return null;
  const actual=getActualAmount(raw);
  return Number.isFinite(actual)?roundRp(actual):null;
}
function renderCashDrawerPreview(){
  const data=getCashDrawerModalBasis();
  const expectedEl=$('cashDrawerExpectedAmount'),baseEl=$('cashDrawerBaseAmount'),adjEl=$('cashDrawerCurrentAdjustment');
  if(expectedEl)expectedEl.innerText=formatRupiah(data.baseAmount);
  if(baseEl)baseEl.innerText=formatRupiah(data.cashFisik);
  if(adjEl)adjEl.innerText=formatSignedRupiah(data.adjustmentAmount);
  const actual=getCashDrawerActualInput();
  const preview=$('cashDrawerStatusPreview');
  if(!preview)return;
  if(actual===null){
    preview.className='cash-drawer-preview empty';
    preview.innerText='Isi cash fisik hari ini.';
    return;
  }
  const diff=roundRp(actual-data.baseAmount);
  const status=getCashDrawerStatus(diff);
  preview.className='cash-drawer-preview '+cashDrawerStatusClass(status);
  const trx=status==='minus'?`Pengeluaran ${CASH_DRAWER_MINUS_CATEGORY_NAME}`:(status==='lebih'?`Pemasukan ${CASH_DRAWER_PLUS_CATEGORY_NAME}`:'tanpa transaksi selisih');
  preview.innerText=`${cashDrawerStatusLabel(status)} - Selisih ${formatSignedRupiah(diff)} dari patokan. Cash aplikasi akan menjadi ${formatRupiah(actual)} (${trx}).`;
}
function setCashDrawerFilter(filter){
  currentCashDrawerFilter=['today','month','all'].includes(filter)?filter:'today';
  ['today','month','all'].forEach(f=>{
    const el=$('drawer-filter-'+f);
    if(el)el.classList.toggle('active',f===currentCashDrawerFilter);
  });
  renderCashDrawerPage();
}
function getCashDrawerFilteredRows(){
  const today=getLocalDateString(),month=today.slice(0,7);
  return (cashDrawerAudits||[]).filter(r=>{
    const d=String(r.dateKey||'').slice(0,10);
    if(currentCashDrawerFilter==='today')return d===today;
    if(currentCashDrawerFilter==='month')return d.startsWith(month);
    return true;
  }).sort((a,b)=>{
    const ta=Date.parse(a.createdAt||'')||Number(a.id)||0;
    const tb=Date.parse(b.createdAt||'')||Number(b.id)||0;
    return tb-ta;
  });
}
function renderCashDrawerHistoryList(){
  const rows=getCashDrawerFilteredRows();
  const count=$('cashDrawerHistoryCount');if(count)count.innerText=`${rows.length} data`;
  const list=$('cashDrawerHistoryList');if(!list)return;
  if(!rows.length){list.innerHTML='<div class="empty">Belum ada riwayat cek cash fisik</div>';return;}
  list.innerHTML=rows.map(r=>{
    const cls=cashDrawerStatusClass(r.status);
    const notif=cashDrawerNotifyStatusText(r.notifyStatus,'list');
    let time='';
    try{time=new Date(r.createdAt).toLocaleString('id-ID',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Jakarta'});}catch(e){}
    const isActive=getLatestCashDrawerAudit(r.dateKey)?.id===r.id;
    return `<div class="cash-drawer-list-item ${cls}"><div style="min-width:0;flex:1"><div class="cash-drawer-list-head"><b>${cashDrawerNotifyLabel(r.status,r.differenceAmount)}</b>${isActive?'<span class="cash-drawer-active-badge">AKTIF</span>':''}</div><small>${escapeHtml(time||r.dateKey)} - Patokan ${formatRupiah(r.baseAmount)} - Cash fisik ${formatRupiah(r.actualAmount)} - Selisih ${formatSignedRupiah(r.adjustmentAmount)} - Notif ${escapeHtml(notif)}${r.note?' - '+escapeHtml(r.note):''}</small></div><div class="cash-drawer-row-actions"><b class="num">${formatSignedRupiah(r.differenceAmount)}</b><button class="mini-btn" type="button" onclick="openCashDrawerAuditModal(${Number(r.id)})">Edit</button><button class="x" type="button" onclick="deleteCashDrawerAuditWithPin(${Number(r.id)})" aria-label="Hapus audit cash fisik">×</button></div></div>`;
  }).join('');
}
function renderCashDrawerPage(){
  const data=getTodayCashFisikData();
  const status=data.latestAudit?cashDrawerNotifyLabel(data.latestAudit.status,data.latestAudit.differenceAmount):'Belum dicek';
  const latestClass=data.latestAudit?cashDrawerStatusClass(data.latestAudit.status):'empty';
  const set=(id,text)=>{const el=$(id);if(el)el.innerText=text};
  set('cashDrawerPageBase',formatRupiah(data.baseAmount));
  set('cashDrawerPageCurrent',formatRupiah(data.cashFisik));
  set('cashDrawerPageAdjustment',formatSignedRupiah(data.adjustmentAmount));
  const st=$('cashDrawerPageStatus');
  if(st){st.className='cash-drawer-status '+latestClass;st.innerText=status;}
  ['today','month','all'].forEach(f=>$('drawer-filter-'+f)?.classList.toggle('active',f===currentCashDrawerFilter));
  renderCashDrawerHistoryList();
}
async function deleteCashDrawerAuditWithPin(id){
  const row=findCashDrawerAudit(id);
  if(!row){showToast('Data cek cash fisik tidak ditemukan');return}
  openPasswordModal(async()=>{
    const ok=confirm(`Hapus data cek cash fisik ${cashDrawerNotifyLabel(row.status,row.differenceAmount)} tanggal ${row.dateKey}?\n\nKalau data aktif dihapus, cash fisik akan mengikuti data cek cash fisik sebelumnya.`);
    if(!ok)return;
    try{
      const {error}=await supabaseClient.from(CASH_DRAWER_TABLE).delete().eq('owner_id',OWNER_ID).eq('id',Number(id));
      if(error)throw error;
      cashDrawerAudits=(cashDrawerAudits||[]).filter(r=>Number(r.id)!==Number(id));
      await syncCashDrawerAdjustmentTransactionForDate(row.dateKey);
      await loadTransactions();
      render();renderCashFisik();renderCashDrawerPage();
      showToast('Data cek cash fisik dihapus dan transaksi Selisih Kas disesuaikan');
    }catch(e){showToast('Gagal hapus cek cash fisik: '+(e.message||e),6000)}
  });
}
function openCashDrawerAuditModal(editId=null){
  cashDrawerEditingId=editId?Number(editId):null;
  const edit=findCashDrawerAudit(cashDrawerEditingId);
  const input=$('cashDrawerActualAmount');if(input)input.value=edit?cashDrawerAmountToInputValue(edit.actualAmount):'';
  const prev=$('cashDrawerActualPreview');if(prev)prev.innerText=edit?formatRupiah(edit.actualAmount):'';
  const note=$('cashDrawerNote');if(note)note.value=edit?String(edit.note||''):'';
  const title=$('cashDrawerModalTitle');if(title)title.innerText=edit?'Edit Cek Cash Fisik':'Cek Cash Fisik Hari Ini';
  const btn=$('cashDrawerSaveBtn');if(btn)btn.innerText=edit?'Update':'Simpan';
  const notifyBtn=$('cashDrawerNotifyBtn');if(notifyBtn)notifyBtn.innerText=edit?'Update & Kirim Notif':'Kirim Notif';
  renderCashDrawerPreview();
  const modal=$('cashDrawerAuditModal');if(modal)modal.classList.remove('hidden');
  setTimeout(()=>$('cashDrawerActualAmount')?.focus(),80);
}
function closeCashDrawerAuditModal(){cashDrawerEditingId=null;$('cashDrawerAuditModal')?.classList.add('hidden')}
function handleCashDrawerActualPreview(input){
  const raw=String(input&&input.value||'').trim();
  const prev=$('cashDrawerActualPreview');
  if(prev)prev.innerText=raw===''?'':formatRupiah(getActualAmount(raw));
  renderCashDrawerPreview();
}
async function notifyCashDrawerStatus(audit){
  if(!ROCKY_STAFF_NOTIFY_CASH_DRAWER_URL||!kasSessionToken)return {ok:false,skipped:true,error:'Sesi PIN belum aktif'};
  const r=normalizeCashDrawerAudit(audit);
  let targetInfo=null;
  try{
    targetInfo=await resolveCashDrawerNotifyTargets(r.dateKey);
  }catch(e){
    return {
      ok:true,
      skipped:true,
      reason:'target_lookup_failed',
      message:'Gagal cek penerima notif cash fisik. Notifikasi tidak dikirim supaya tidak broadcast ke semua staff.',
      error:String(e?.message||e),
      sent:0,
      total:0,
      dateKey:r.dateKey
    };
  }
  if(!targetInfo.usernames.length){
    return {
      ok:true,
      skipped:true,
      reason:'no_eligible_cash_drawer_targets',
      message:'Tidak ada staf yang sudah absen atau harian yang transaksi hari ini.',
      sent:0,
      total:0,
      ...targetInfo
    };
  }
  const body={
    auditId:String(r.id),
    dateKey:r.dateKey,
    status:r.status,
    amount:Math.abs(r.differenceAmount),
    expectedAmount:r.expectedAmount,
    actualAmount:r.actualAmount,
    differenceAmount:r.differenceAmount,
    adjustmentAmount:r.adjustmentAmount,
    note:r.note,
    source:'kas_pribadi_cash_drawer',
    createdByName:'Kas Pribadi',
    targetRule:targetInfo.rule,
    targetUsernames:targetInfo.usernames,
    targetCount:targetInfo.usernames.length,
    staffAttendedUsernames:targetInfo.staffAttendedUsernames,
    dailyTransactionUsernames:targetInfo.dailyTransactionUsernames
  };
  const res=await fetch(ROCKY_STAFF_NOTIFY_CASH_DRAWER_URL,{
    method:'POST',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+kasSessionToken},
    body:JSON.stringify(body)
  });
  const data=await res.json().catch(()=>({ok:false,status:res.status}));
  if(!res.ok||data.ok===false)throw new Error(data.error||data.message||`HTTP ${res.status}`);
  return data;
}
async function saveCashDrawerAudit(shouldNotify=false){
  if(shouldNotify&&!kasSessionToken){
    openPasswordModal(()=>{saveCashDrawerAudit(true);});
    showToast('Masukkan PIN Kas Pribadi untuk mengirim notifikasi staff');
    return;
  }
  const actual=getCashDrawerActualInput();
  if(actual===null){showToast('Isi cash fisik hari ini');return}
  if(actual<0){showToast('Nominal cash fisik tidak valid');return}
  if(!supabaseClient){showToast('Supabase belum aktif');return}
  if(!cashDrawerTableReady){
    try{await loadCashDrawerAudits();}catch(e){
      showToast('Tabel audit cash fisik belum ada. Jalankan SQL cash_drawer_audits dulu.',5000);
      return;
    }
  }
  const edit=findCashDrawerAudit(cashDrawerEditingId);
  const data=getCashDrawerModalBasis();
  const diff=roundRp(actual-data.baseAmount);
  const status=getCashDrawerStatus(diff);
  const note=String($('cashDrawerNote')?.value||'').trim();
  const txInfo=status==='minus'
    ? `Akan dibuat Pengeluaran kategori ${CASH_DRAWER_MINUS_CATEGORY_NAME}.`
    : (status==='lebih'?`Akan dibuat Pemasukan kategori ${CASH_DRAWER_PLUS_CATEGORY_NAME}.`:'PAS, tidak membuat transaksi selisih kas.');
  const notifyInfo=shouldNotify?'Notifikasi akan dikirim ke aplikasi staff.':'Disimpan saja, notifikasi tidak dikirim ke staff.';
  const ok=confirm(`${edit?'Update':'Simpan'} cek cash fisik hari ini?\n\nPatokan aplikasi: ${formatRupiah(data.baseAmount)}\nCash tampil sekarang: ${formatRupiah(data.cashFisik)}\nCash fisik hari ini: ${formatRupiah(actual)}\nStatus: ${cashDrawerNotifyLabel(status,diff)}\n\n${txInfo}\nTransaksi selisih aktif tanggal ini akan mengikuti cek cash fisik terakhir.\n${notifyInfo}`);
  if(!ok)return;
  const now=new Date().toISOString();
  const row={
    id:edit?Number(edit.id):Date.now()+Math.floor(Math.random()*1000),
    owner_id:OWNER_ID,
    dateKey:data.today,
    baseAmount:data.baseAmount,
    expectedAmount:data.baseAmount,
    actualAmount:actual,
    differenceAmount:diff,
    previousAdjustmentAmount:data.adjustmentAmount,
    adjustmentAmount:diff,
    status,
    note,
    notifyStatus:shouldNotify?'pending':'saved_only',
    notifyResponse:shouldNotify?null:{savedOnly:true},
    createdAt:edit?edit.createdAt:now,
    updatedAt:now
  };
  let saved=null;
  try{
    saved=edit?await updateCashDrawerAuditRecord(edit.id,row):await insertCashDrawerAudit(row);
  }catch(e){
    showToast('Gagal simpan audit cash fisik: '+(e.message||e),6000);
    return;
  }
  try{
    await syncCashDrawerAdjustmentTransactionForDate(saved.dateKey);
    await loadTransactions();
  }catch(e){
    showToast('Cek cash fisik tersimpan, tapi transaksi Selisih Kas gagal dibuat: '+(e.message||e),7000);
    return;
  }
  if(shouldNotify){
    try{
      const notifyResult=await notifyCashDrawerStatus(saved);
      if(notifyResult&&notifyResult.skipped){
        saved=await updateCashDrawerAuditNotify(saved,'skipped',notifyResult);
        showToast(`Cek cash fisik ${edit?'diupdate':'tersimpan'}: ${cashDrawerNotifyLabel(status,diff)}. Notifikasi staff tidak dikirim: ${cashDrawerNotifySkipText(notifyResult)}.`,7000);
      }else{
        saved=await updateCashDrawerAuditNotify(saved,'sent',notifyResult);
        const targetCount=Number(notifyResult?.targetUsers||notifyResult?.targetCount||0);
        showToast(`Cek cash fisik ${edit?'diupdate':'tersimpan'}: ${cashDrawerNotifyLabel(status,diff)}. Notifikasi staff terkirim${targetCount?` ke ${targetCount} user`:''}.`);
      }
    }catch(e){
      saved=await updateCashDrawerAuditNotify(saved,'failed',{error:String(e.message||e)});
      showToast(`Cek cash fisik ${edit?'diupdate':'tersimpan'}, tapi notifikasi staff gagal: ${e.message||e}`,6000);
    }
  }else{
    showToast(`Cek cash fisik ${edit?'diupdate':'tersimpan'}: ${cashDrawerNotifyLabel(status,diff)}. Notifikasi staff tidak dikirim.`);
  }
  cashDrawerEditingId=null;
  closeCashDrawerAuditModal();
  render();
  renderCashFisik();
  renderCashDrawerPreview();
  renderCashDrawerPage();
}

function renderCashFisik(){
  const data=getTodayCashFisikData();
  const manualIncome=data.manualIncome,fbTotal=data.fbTotal,opsTotal=data.opsTotal,laciFundedTotal=Number(data.laciFundedTotal||0),stockLaciTotal=Number(data.stockLaciTotal||0),co=data.co,cashFisik=data.cashFisik;
  // Update home card gabungan
  const cfEl=$('cashFisikTotal');
  if(cfEl){cfEl.innerText=formatRupiah(cashFisik);cfEl.style.color=cashFisik<0?'var(--red)':'#2563eb';}
  // Update info text dengan breakdown sumber cash fisik
  const infoEl=$('todayFirebaseIncomeInfo');
  if(infoEl){
    const parts=[];
    if(fbTotal>0)parts.push(`Server Pusat ${formatRupiah(fbTotal)}`);
    if(opsTotal>0)parts.push(`Ops -${formatRupiah(opsTotal)}`);
    if(laciFundedTotal>0)parts.push(`Ambil Laci -${formatRupiah(laciFundedTotal)}`);
    if(stockLaciTotal>0)parts.push(`Belanja Barang -${formatRupiah(stockLaciTotal)}`);
    if(co.qris>0)parts.push(`QRIS -${formatRupiah(co.qris)}`);
    if(co.tabungan>0)parts.push(`Tabungan -${formatRupiah(co.tabungan)}`);
    if(co.bonus>0)parts.push(`Tarik Bonus -${formatRupiah(co.bonus)}`);
    if(data.adjustmentAmount!==0)parts.push(`Cash fisik ${formatSignedRupiah(data.adjustmentAmount)}`);
    if(manualIncome>0)parts.push(`Manual ${formatRupiah(manualIncome)} tidak masuk cash`);
    infoEl.innerText=parts.length?parts.join(' · '):'Server Pusat - Ops Toko - QRIS - Tabungan - Tarik Bonus · Hutang masuk Saldo Bersih';
  }
  // Update ops total di breakdown
  const opsTodayHomeEl=$('opsTodayHomeTotal');if(opsTodayHomeEl)opsTodayHomeEl.innerText=formatRupiah(opsTotal);
  const laciRow=$('laciFundedBreakdownRow'),laciVal=$('laciFundedTodayHomeTotal');
  if(laciRow)laciRow.style.display=laciFundedTotal>0?'flex':'none';
  if(laciVal)laciVal.innerText=formatRupiah(laciFundedTotal);
  const stockLaciRow=$('stockLaciBreakdownRow'),stockLaciVal=$('stockLaciTodayHomeTotal');
  if(stockLaciRow)stockLaciRow.style.display=stockLaciTotal>0?'flex':'none';
  if(stockLaciVal)stockLaciVal.innerText=formatRupiah(stockLaciTotal);
  const qEl=$('cashOutQrisTotal');if(qEl)qEl.innerText=formatRupiah(co.qris);
  const tEl=$('cashOutTabunganTotal');if(tEl)tEl.innerText=formatRupiah(co.tabungan);
  const bEl=$('cashOutBonusTotal');if(bEl)bEl.innerText=formatRupiah(co.bonus);
  renderCashDrawerHomeStatus(data);
  // Update modal ringkasan
  const mf=$('cashOutModalFisikTotal');if(mf){mf.innerText=formatRupiah(cashFisik);mf.style.color=cashFisik<0?'var(--red)':'#1d4ed8';}
  const mq=$('cashOutModalQris');if(mq)mq.innerText=formatRupiah(co.qris);
  const mt=$('cashOutModalTabungan');if(mt)mt.innerText=formatRupiah(co.tabungan);
  const mb=$('cashOutModalBonus');if(mb)mb.innerText=formatRupiah(co.bonus);
  renderCashDrawerPreview();
}

// =====================================================
// RINGKASAN LABA BARU — filter harian/bulanan/tahunan/custom
// Angka utama menampilkan Sisa Operasional = Limit 20% - Terpakai.
// Limit 20% tetap dihitung dari pendapatan manual + Server Pusat sesuai periode.
// =====================================================
let currentProfitFilter='today';
function setProfitFilter(f){
  currentProfitFilter=f;
  ['today','month','year','custom'].forEach(x=>{
    const el=$('ps-tab-'+x);if(el)el.classList.toggle('active',x===f);
  });
  const rangeRow=$('psCustomRange');
  if(rangeRow)rangeRow.style.display=f==='custom'?'grid':'none';
  if(f==='custom'){
    const today=getLocalDateString();
    if($('psStartDate')&&!$('psStartDate').value)$('psStartDate').value=today;
    if($('psEndDate')&&!$('psEndDate').value)$('psEndDate').value=today;
  }
  renderProfitSummary();
}
function getProfitSummaryData(filter){
  const today=getLocalDateString();
  const thisMonth=today.slice(0,7);
  const thisYear=today.slice(0,4);
  const s=$('psStartDate')?$('psStartDate').value:'';
  const e=$('psEndDate')?$('psEndDate').value:'';
  // Pendapatan: dari Supabase (manual + Server Pusat lock) + todayFirebase kalau filter today/month/year/custom mencakup hari ini
  let incomeRows=[], expenseRows=[], stockRows=[];
  const allTx=getDashboardTransactions();
  // Helper: expense bisnis = expense tapi BUKAN cashout, BUKAN sumber Dana Darurat, & BUKAN Belanja Barang Toko
  const isRealExpense=t=>t.type==='expense'&&!isCashOut(t)&&!isEmergencyFundedTx(t)&&!isStockPurchaseTx(t);
  let datePred=null;
  if(filter==='today'){
    incomeRows=allTx.filter(t=>t.type==='income'&&t.date===today);
    expenseRows=allTx.filter(t=>isRealExpense(t)&&t.date===today);
    stockRows=allTx.filter(t=>isStockPurchaseTx(t)&&t.date===today);
    datePred=d=>d===today;
  } else if(filter==='month'){
    incomeRows=allTx.filter(t=>t.type==='income'&&String(t.date||'').startsWith(thisMonth));
    expenseRows=allTx.filter(t=>isRealExpense(t)&&String(t.date||'').startsWith(thisMonth));
    stockRows=allTx.filter(t=>isStockPurchaseTx(t)&&String(t.date||'').startsWith(thisMonth));
    datePred=d=>d.startsWith(thisMonth);
  } else if(filter==='year'){
    incomeRows=allTx.filter(t=>t.type==='income'&&String(t.date||'').startsWith(thisYear));
    expenseRows=allTx.filter(t=>isRealExpense(t)&&String(t.date||'').startsWith(thisYear));
    stockRows=allTx.filter(t=>isStockPurchaseTx(t)&&String(t.date||'').startsWith(thisYear));
    datePred=d=>d.startsWith(thisYear);
  } else { // custom
    if(!s||!e)return null;
    incomeRows=allTx.filter(t=>t.type==='income'&&t.date>=s&&t.date<=e);
    expenseRows=allTx.filter(t=>isRealExpense(t)&&t.date>=s&&t.date<=e);
    stockRows=allTx.filter(t=>isStockPurchaseTx(t)&&t.date>=s&&t.date<=e);
    datePred=d=>d>=s&&d<=e;
  }
  // Tambahkan Server Pusat hari ini jika mencakup hari ini dan belum ada di Supabase
  const fbToday=Number(todayFirebaseIncomeTotal||0);
  const uploadedTodayTx=getUploadedFirebaseTransaction(today);
  const todayCovered=(filter==='today')||(filter==='month'&&today.startsWith(thisMonth))||(filter==='year'&&today.startsWith(thisYear))||(filter==='custom'&&s&&e&&today>=s&&today<=e);
  let fbExtra=0;
  if(todayCovered&&fbToday>0&&!uploadedTodayTx)fbExtra=fbToday;
  const piutangPayments = incomeRows.filter(isPiutangPaymentTx);
  const piutangPaymentTotal = piutangPayments.reduce((sum,t)=>sum+Number(t.amount||0),0);
  const piutangExpenseTotal = expenseRows.filter(isPiutangExpenseTx).reduce((sum,t)=>sum+Number(t.amount||0),0);
  const piutangOffset = Math.min(piutangExpenseTotal, piutangPaymentTotal);
  const realIncomeRows = incomeRows.filter(t=>!isPiutangPaymentTx(t)&&!isGoldSellTx(t)&&!isSaldoAwalTx(t));

  const totalIncome=realIncomeRows.reduce((sum,t)=>sum+Number(t.amount||0),0)+fbExtra;
  const manualIncome=realIncomeRows.filter(t=>!isFirebaseUploaded(t)&&!t.__firebasePreview&&!isCashDrawerAdjustmentTx(t)).reduce((sum,t)=>sum+Number(t.amount||0),0);
  const totalExpense=expenseRows.reduce((sum,t)=>sum+Number(t.amount||0),0) - piutangOffset;
  const stockPurchase=stockRows.reduce((sum,t)=>sum+Number(t.amount||0),0);
  const profitBreakdown=computeEstimatedGrossProfit(totalIncome,datePred);
  const laba=profitBreakdown.totalProfit;
  const modalShare=Math.max(0,Math.round(totalIncome-laba));
  const modalRemain=Math.round(modalShare-stockPurchase);
  const sisaOperasional=Math.round(laba-totalExpense);
  return {totalIncome,manualIncome,totalExpense,stockPurchase,modalShare,modalRemain,laba,laba20:laba,profitBreakdown,sisaOperasional,labaBersih:Math.max(0,sisaOperasional)};
}
function renderProfitSummary(){
  const data=getProfitSummaryData(currentProfitFilter);
  const labaEl=$('psLaba'),descEl=$('psDesc'),pendEl=$('psPendapatan'),pengeEl=$('psPengeluaran'),bersihEl=$('psLabaBersih'),lblEl=$('psProfitLabel');
  if(!data){
    if(labaEl)labaEl.innerText='Pilih tanggal dulu';
    if(descEl)descEl.innerText='Pilih rentang tanggal custom';
    return;
  }
  const {totalIncome,totalExpense,laba,profitBreakdown,sisaOperasional}=data;
  const filterLabel={today:'Hari Ini',month:'Bulan Ini',year:'Tahun Ini',custom:'Custom'}[currentProfitFilter]||'';
  const hasDigital=Number(profitBreakdown?.digitalOmzet||0)>0;
  if(lblEl)lblEl.innerText=hasDigital?'Laba Est':'Limit 20%';
  if(labaEl){labaEl.innerText=formatRupiah(sisaOperasional);labaEl.style.color=sisaOperasional>=0?'#69f0ae':'#ff5252';}
  if(descEl)descEl.innerText=hasDigital
    ? `Sisa operasional ${filterLabel}: laba est ${formatRupiah(laba)} (20% Reg + PPOB ${formatRupiah(profitBreakdown.digitalProfit)}) - terpakai ${formatRupiah(totalExpense)}`
    : `Sisa operasional ${filterLabel}: limit 20% ${formatRupiah(laba)} - terpakai ${formatRupiah(totalExpense)}`;
  if(pendEl)pendEl.innerText=formatRupiah(totalIncome);
  if(pengeEl)pengeEl.innerText=formatRupiah(totalExpense);
  if(bersihEl){bersihEl.innerText=formatRupiah(laba);bersihEl.style.color=laba>=0?'#69f0ae':'#ff5252';}
}
function showExpenseListTodayModal(){
  const today=getLocalDateString();
  const expenses=getDashboardTransactions().filter(t=>isBusinessExpense(t)&&t.date===today);
  expenses.sort((a,b)=>b.id-a.id);
  const total=expenses.reduce((sum,t)=>sum+Number(t.amount||0),0);
  $('expenseListTotal').innerText=formatRupiah(total);
  $('expenseListSubtitle').innerText=`${expenses.length} transaksi · Pengeluaran hari ini (${today})`;
  const c=$('expenseListContent');
  if(!expenses.length){c.innerHTML='<div class="empty">Belum ada pengeluaran hari ini</div>';}
  else{c.innerHTML=expenses.slice(0,100).map(t=>{
    const amt=Math.abs(Number(t.amount||0));
    const sign=Number(t.amount)<0?'+':'-';
    const colorClass=Number(t.amount)<0?'green':'red';
    const laciFunded=isLaciFundedTx(t);
    const desc=laciFunded?cleanLaciFundedDesc(t.description):cleanFirebaseDesc(t.description);
    const laciBadge=laciFunded?'<span class="laci-source-badge">Pakai Cash Laci</span>':'';
    return `<div class="item"><div class="left"><div class="icon out">-</div><div class="desc"><b>${escapeHtml(desc)}</b><small>${t.date}</small><div>${getExpenseCategoryChip(t)}${laciBadge}</div></div></div><div class="right"><b class="num ${colorClass}">${sign}${formatRupiah(amt).replace('Rp','')}</b></div></div>`;
  }).join('')}
  $('expenseListModal').classList.remove('hidden');
}
function showManualIncomeListModalFiltered(){
  const today=getLocalDateString(), thisMonth=today.slice(0,7);
  let incomes=getDashboardTransactions().filter(t=>t.type==='income'&&!isFirebaseUploaded(t)&&!isPiutangPaymentTx(t)&&!isGoldSellTx(t)&&!isSaldoAwalTx(t));
  let subtitle='';
  if(currentProfitFilter==='today'){
    incomes=incomes.filter(t=>t.date===today);
    subtitle='Pendapatan hari ini';
  } else if(currentProfitFilter==='month'){
    incomes=incomes.filter(t=>String(t.date||'').startsWith(thisMonth));
    subtitle='Pendapatan bulan ini';
  } else if(currentProfitFilter==='year'){
    incomes=incomes.filter(t=>String(t.date||'').startsWith(today.slice(0,4)));
    subtitle='Pendapatan tahun ini';
  } else if(currentProfitFilter==='custom'){
    const s=$('profitFilterStartDate')?$('profitFilterStartDate').value:'';
    const e=$('profitFilterEndDate')?$('profitFilterEndDate').value:'';
    if(s&&e){
      incomes=incomes.filter(t=>t.date>=s&&t.date<=e);
      subtitle=`${s} s/d ${e}`;
    }
  }
  incomes.sort((a,b)=>b.id-a.id);
  const total=incomes.reduce((sum,t)=>sum+Number(t.amount||0),0);
  $('manualIncomeListTotal').innerText=formatRupiah(total);
  $('manualIncomeListSubtitle').innerText=`${incomes.length} transaksi · ${subtitle}`;
  const c=$('manualIncomeListContent');
  if(!incomes.length){c.innerHTML='<div class="empty">Belum ada pendapatan luar server</div>';}
  else{c.innerHTML=incomes.slice(0,200).map(t=>`<div class="item"><div class="left"><div class="icon in">+</div><div class="desc"><b>${escapeHtml(cleanFirebaseDesc(t.description))}</b><small>${t.date}</small></div></div><div class="right"><b class="num green">+${formatRupiah(t.amount).replace('Rp','')}</b></div></div>`).join('');}
  $('manualIncomeListModal').classList.remove('hidden');
}
function closeManualIncomeListModal(){$('manualIncomeListModal').classList.add('hidden');}
function showExpenseListModalFiltered(){
  const today=getLocalDateString(), thisMonth=today.slice(0,7);
  const s=$('filterStartDate')?$('filterStartDate').value:'', e=$('filterEndDate')?$('filterEndDate').value:'';
  let expenses=getDashboardTransactions().filter(t=>isBusinessExpense(t));
  let subtitle='';
  if(currentFilter==='today'){
    expenses=expenses.filter(t=>t.date===today);
    subtitle='Pengeluaran hari ini';
  } else if(currentFilter==='month'){
    expenses=expenses.filter(t=>String(t.date||'').startsWith(thisMonth));
    subtitle='Pengeluaran bulan ini';
  } else if(currentFilter==='range'){
    expenses=expenses.filter(t=>t.date>=s&&t.date<=e);
    subtitle=s&&e?`Pengeluaran ${s} s.d ${e}`:'Pengeluaran custom';
  } else {
    subtitle='Semua pengeluaran';
  }
  expenses.sort((a,b)=>b.date.localeCompare(a.date)||(b.id-a.id));
  const total=expenses.reduce((sum,t)=>sum+Number(t.amount||0),0);
  $('expenseListTotal').innerText=formatRupiah(total);
  $('expenseListSubtitle').innerText=`${expenses.length} transaksi · ${subtitle}`;
  const c=$('expenseListContent');
  if(!expenses.length){c.innerHTML='<div class="empty">Belum ada pengeluaran</div>';}
  else{c.innerHTML=expenses.slice(0,100).map(t=>{const laciFunded=isLaciFundedTx(t);const desc=laciFunded?cleanLaciFundedDesc(t.description):cleanFirebaseDesc(t.description);const laciBadge=laciFunded?'<span class="laci-source-badge">Pakai Cash Laci</span>':'';return `<div class="item"><div class="left"><div class="icon out">-</div><div class="desc"><b>${escapeHtml(desc)}${isFirebaseUploaded(t)?'<span class="lock-badge">SERVER LOCK</span>':''}</b><small>${t.date}</small><div>${getExpenseCategoryChip(t)}${laciBadge}</div></div></div><div class="right"><b class="num red">-${formatRupiah(t.amount).replace('Rp','')}</b></div></div>`;}).join('')+(expenses.length>100?`<div class="empty">Ditampilkan 100 dari ${expenses.length} data</div>`:'')}
  $('expenseListModal').classList.remove('hidden');
}
function showExpenseListModal(){
  const expenses=getDashboardTransactions().filter(t=>isBusinessExpense(t));
  expenses.sort((a,b)=>b.date.localeCompare(a.date)||(b.id-a.id));
  const total=expenses.reduce((s,t)=>s+Number(t.amount||0),0);
  $('expenseListTotal').innerText=formatRupiah(total);
  $('expenseListSubtitle').innerText=expenses.length+' transaksi pengeluaran bisnis (semua data)';
  const c=$('expenseListContent');
  if(!expenses.length){c.innerHTML='<div class="empty">Belum ada pengeluaran</div>';}
  else{c.innerHTML=expenses.slice(0,100).map(t=>{const laciFunded=isLaciFundedTx(t);const desc=laciFunded?cleanLaciFundedDesc(t.description):cleanFirebaseDesc(t.description);const laciBadge=laciFunded?'<span class="laci-source-badge">Pakai Cash Laci</span>':'';return `<div class="item"><div class="left"><div class="icon out">-</div><div class="desc"><b>${escapeHtml(desc)}${isFirebaseUploaded(t)?'<span class="lock-badge">SERVER LOCK</span>':''}</b><small>${t.date}</small><div>${getExpenseCategoryChip(t)}${laciBadge}</div></div></div><div class="right"><b class="num red">-${formatRupiah(t.amount).replace('Rp','')}</b></div></div>`;}).join('')+(expenses.length>100?`<div class="empty">Ditampilkan 100 dari ${expenses.length} data</div>`:'')}
  $('expenseListModal').classList.remove('hidden');
}
function showStockPurchaseListModal(){
  const rows=getDashboardTransactions().filter(t=>isStockPurchaseTx(t));
  rows.sort((a,b)=>b.date.localeCompare(a.date)||(Number(b.id||0)-Number(a.id||0)));
  const total=rows.reduce((s,t)=>s+Number(t.amount||0),0);
  $('expenseListTotal').innerText=formatRupiah(total);
  $('expenseListSubtitle').innerText=`${rows.length} transaksi · Belanja Barang Toko (Potong Saldo Bersih, bukan pengeluaran)`;
  const c=$('expenseListContent');
  if(!rows.length){
    c.innerHTML='<div class="empty">Belum ada catatan Belanja Barang Toko</div>';
  }else{
    c.innerHTML=rows.slice(0,120).map(t=>{
      const laci=isStockPurchaseLaciTx(t);
      const desc=cleanStockPurchaseDesc(t.description);
      const badge=`<span class="stock-source-badge">Belanja Barang Toko</span>${laci?'<span class="laci-source-badge">Pakai Cash Laci</span>':''}`;
      return `<div class="item"><div class="left"><div class="icon out">B</div><div class="desc"><b>${escapeHtml(desc)}</b><small>${t.date}</small><div>${badge}</div></div></div><div class="right"><b class="num" style="color:#0f766e">-${formatRupiah(t.amount).replace('Rp','')}</b></div></div>`;
    }).join('')+(rows.length>120?`<div class="empty">Ditampilkan 120 dari ${rows.length} data</div>`:'');
  }
  $('expenseListModal').classList.remove('hidden');
}
function closeExpenseListModal(){$('expenseListModal').classList.add('hidden');}


// =====================================================
// LAPORAN KEUANGAN RINCI DI APLIKASI
// =====================================================
function setFinanceReportFilter(f){
  currentFinanceReportFilter=f;
  ['today','month','range','all'].forEach(x=>{const el=$('report-filter-'+x);if(el)el.classList.toggle('active',x===f)});
  const box=$('reportRangeBox');if(box)box.classList.toggle('hidden',f!=='range');
  if(f==='range'){
    const today=getLocalDateString();
    if($('reportStartDate')&&!$('reportStartDate').value)$('reportStartDate').value=today;
    if($('reportEndDate')&&!$('reportEndDate').value)$('reportEndDate').value=today;
  }
  renderFinanceReport();
}
function getFinanceReportPeriod(){
  const today=getLocalDateString(),month=today.slice(0,7);
  if(currentFinanceReportFilter==='today')return {label:`Hari Ini (${today})`,start:today,end:today,mode:'today'};
  if(currentFinanceReportFilter==='month')return {label:`Bulan Ini (${month})`,start:`${month}-01`,end:getMonthEndDate(month),mode:'month'};
  if(currentFinanceReportFilter==='range')return {label:`Custom`,start:$('reportStartDate')?$('reportStartDate').value:'',end:$('reportEndDate')?$('reportEndDate').value:'',mode:'range'};
  const dates=(getDashboardTransactions()||[]).map(t=>String(t.date||'')).filter(Boolean).sort();
  return {label:'Semua Data',start:dates[0]||today,end:dates[dates.length-1]||today,mode:'all'};
}
function getFinanceReportRows(){
  const p=getFinanceReportPeriod();
  let rows=(getDashboardTransactions()||[]).filter(t=>p.mode==='all'?true:(t.date>=p.start&&t.date<=p.end));
  const today=getLocalDateString();
  const live=getTodayFirebasePreviewTransaction();
  if(live&&p.mode!=='all'&&today>=p.start&&today<=p.end&&!getUploadedFirebaseTransaction(today))rows=[...rows,live];
  if(live&&p.mode==='all'&&!getUploadedFirebaseTransaction(today))rows=[...rows,live];
  return rows.slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||((Number(b.id)||0)-(Number(a.id)||0)));
}
function getReportCategoryPalette(idx,name){
  const palettes=[
    {bg:'#fff7ed',bgSoft:'#ffedd5',border:'#fdba74',bar:'#f97316',ink:'#9a3412',muted:'#c2410c'},
    {bg:'#eff6ff',bgSoft:'#dbeafe',border:'#93c5fd',bar:'#2563eb',ink:'#1d4ed8',muted:'#2563eb'},
    {bg:'#f0fdf4',bgSoft:'#dcfce7',border:'#86efac',bar:'#16a34a',ink:'#15803d',muted:'#16a34a'},
    {bg:'#fdf2f8',bgSoft:'#fce7f3',border:'#f9a8d4',bar:'#db2777',ink:'#be185d',muted:'#db2777'},
    {bg:'#f5f3ff',bgSoft:'#ede9fe',border:'#c4b5fd',bar:'#7c3aed',ink:'#6d28d9',muted:'#7c3aed'},
    {bg:'#ecfeff',bgSoft:'#cffafe',border:'#67e8f9',bar:'#0891b2',ink:'#0e7490',muted:'#0891b2'},
    {bg:'#fffbeb',bgSoft:'#fef3c7',border:'#fcd34d',bar:'#d97706',ink:'#b45309',muted:'#d97706'},
    {bg:'#fef2f2',bgSoft:'#fee2e2',border:'#fca5a5',bar:'#dc2626',ink:'#b91c1c',muted:'#dc2626'}
  ];
  const safeIdx=Math.abs(Number(idx)||0)%palettes.length;
  return palettes[safeIdx];
}

function toggleReportCategoryDetail(idx){
  const el=$('report-cat-detail-'+idx);
  if(!el)return;
  el.classList.toggle('hidden');
}
function renderFinanceReport(){
  if(!$('reportCategoryList'))return;
  const p=getFinanceReportPeriod();
  const rows=getFinanceReportRows();
  const allIncomes = rows.filter(t=>t.type==='income');
  const piutangPayments = allIncomes.filter(isPiutangPaymentTx);
  const piutangPaymentTotal = piutangPayments.reduce((s,t)=>s+Number(t.amount||0),0);
  const goldSellTotal = allIncomes.filter(isGoldSellTx).reduce((s,t)=>s+Number(t.amount||0),0);
  const reportDatePred=p.mode==='all'?null:(d=>Boolean(p.start&&p.end&&d>=p.start&&d<=p.end));
  const saldoAwalTablePeriod = getOpeningBalanceTotal(reportDatePred);
  const saldoAwalTableAll = getOpeningBalanceTotal(null);
  const saldoAwalLegacy = allIncomes.filter(isSaldoAwalTx).reduce((s,t)=>s+Number(t.amount||0),0);
  const saldoAwalTotal = saldoAwalTablePeriod + saldoAwalLegacy;
  const income = allIncomes.filter(t=>!isPiutangPaymentTx(t)&&!isGoldSellTx(t)&&!isSaldoAwalTx(t)).reduce((s,t)=>s+Number(t.amount||0),0);
  const expenses=rows.filter(t=>isBusinessExpense(t));
  const piutangExpenseTotal=expenses.filter(isPiutangExpenseTx).reduce((s,t)=>s+Number(t.amount||0),0);
  const piutangOffset=Math.min(piutangExpenseTotal, piutangPaymentTotal);
  const expenseTotal=expenses.reduce((s,t)=>s+Number(t.amount||0),0) - piutangOffset;
  const stockPurchaseTotal=rows.filter(t=>isStockPurchaseTx(t)).reduce((s,t)=>s+Number(t.amount||0),0);
  const cashOut=rows.filter(t=>isCashOut(t)).reduce((s,t)=>s+Number(t.amount||0),0);
  const net=income+piutangPaymentTotal+goldSellTotal+saldoAwalTotal-expenseTotal-stockPurchaseTotal;
  const profitBreakdown=computeEstimatedGrossProfit(income,reportDatePred);
  const profit20=profitBreakdown.totalProfit;
  const modalShare=Math.max(0,Math.round(income-profit20));
  const modalRemain=Math.round(modalShare-stockPurchaseTotal);
  const opsRemain=Math.round(profit20-expenseTotal);
  const set=(id,val,cls)=>{const el=$(id);if(el){el.innerText=formatRupiah(val);if(cls)el.className='num '+cls}};
  set('reportIncome',income,'green');set('reportExpense',expenseTotal,'red');set('reportNet',net,net>=0?'blue':'red');set('reportCashOut',cashOut,'gold');set('reportProfit20',profit20,'blue');set('reportOpsRemain',opsRemain,opsRemain>=0?'green':'red');set('reportStockPurchase',stockPurchaseTotal,'');set('reportModalRemain',modalRemain,modalRemain>=0?'green':'red');
  const saReportNote=$('reportSaldoAwalNote');
  if(saReportNote){
    const totalAllSaldoAwal=saldoAwalTableAll+saldoAwalLegacy;
    if(totalAllSaldoAwal>0){
      saReportNote.style.display='block';
      saReportNote.innerText=saldoAwalTotal!==totalAllSaldoAwal
        ?`+ Saldo Awal Periode: ${formatRupiah(saldoAwalTotal)} · Total Saldo Awal Tersimpan (Kebal Reset): ${formatRupiah(totalAllSaldoAwal)}`
        :`+ Termasuk Saldo Awal (Kebal Reset): ${formatRupiah(totalAllSaldoAwal)} -> menambah Saldo Bersih, tidak masuk Omzet/Laba.`;
    }else{saReportNote.style.display='none';saReportNote.innerText='';}
  }
  if($('reportProfitLabel'))$('reportProfitLabel').innerText=profitBreakdown.digitalOmzet>0?'Laba Est (20% + PPOB)':'Laba 20%';
  if($('reportPeriodLabel'))$('reportPeriodLabel').innerText=p.mode==='range'?`${p.start||'-'} s.d ${p.end||'-'}`:p.label;
  if($('reportCount'))$('reportCount').innerText=`${rows.length} data`;
  const byCat={};expenses.forEach(t=>{const nm=getExpenseCategoryName(t);if(!byCat[nm])byCat[nm]={total:0,rows:[]};byCat[nm].total+=Number(t.amount||0);byCat[nm].rows.push(t)});
  if (piutangOffset > 0 && byCat['Piutang']) {
    byCat['Piutang'].total = Math.max(0, byCat['Piutang'].total - piutangOffset);
  }
  const catRows=Object.entries(byCat).sort((a,b)=>b[1].total-a[1].total);
  const catBox=$('reportCategoryList');
  if(!catRows.length){catBox.innerHTML='<div class="empty">Belum ada pengeluaran di periode ini</div>'}
  else catBox.innerHTML=catRows.map(([name,info],idx)=>{
    const total=info.total;const pct=expenseTotal?Math.round((total/expenseTotal)*100):0;
    const pal=getReportCategoryPalette(idx,name);
    const catStyle=`--cat-bg:${pal.bg};--cat-bg-soft:${pal.bgSoft};--cat-border:${pal.border};--cat-bar:${pal.bar};--cat-ink:${pal.ink};--cat-muted:${pal.muted};`;
    const sorted=(info.rows||[]).slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||((Number(b.id)||0)-(Number(a.id)||0)));
    const detailRows=sorted.map(t=>{
      const laciFunded=isLaciFundedTx(t);
      const rawDesc=cleanFirebaseDesc(t.description||'Pengeluaran');
      const desc=laciFunded?cleanLaciFundedDesc(rawDesc):rawDesc;
      const isMemo = desc.startsWith('Memo ') && desc.includes('ambil bonus');
      const isHutang = desc.startsWith('[AUTO-HUTANG-STAFF:');
      if (isMemo) {
        return `<div class="category-detail-row memo-brutalist"><div style="min-width:0; grid-column: 1 / -1;"><b>${escapeHtml(desc)}</b><small>${escapeHtml(t.date||'-')}</small></div></div>`;
      }
      if (isHutang) {
        let cleanDesc = desc.replace(/\[AUTO-HUTANG-STAFF:[^\]]+\]\s*/, '');
        let parts = cleanDesc.split(': ');
        let mainTitle = parts[0];
        // Support both old format (', ') and new format (' | ')
        let splitChar = parts.length > 1 && parts[1].includes(' | ') ? ' | ' : ', ';
        let details = parts.length > 1 ? parts[1].split(splitChar).map(s => `<span style="display:block;margin-top:4px;">• ${escapeHtml(s)}</span>`).join('') : '';
        
        return `<div class="category-detail-row hutang-brutalist" style="display:flex; justify-content:space-between; align-items:flex-start;">
          <div style="min-width:0; display:flex; flex-direction:column; gap:2px;">
            <b style="font-size:15px; text-transform:uppercase; letter-spacing:1px; margin-bottom:4px;">⚠️ ${escapeHtml(mainTitle)}</b>
            <div style="font-size:13px; line-height:1.4; color:#fff; font-weight:600; font-family:monospace;">${details}</div>
            <small style="margin-top:6px;">${escapeHtml(t.date||'-')}</small>
          </div>
          <b class="num" style="margin-left:12px; font-size:18px; white-space:nowrap; flex-shrink:0;">${formatRupiah(t.amount)}</b>
        </div>`;
      }
      const laciBadge=laciFunded?'<span class="laci-source-badge">Pakai Cash Laci</span>':'';
      return `<div class="category-detail-row"><div style="min-width:0"><b>${escapeHtml(desc)}${laciBadge}</b><small>${escapeHtml(t.date||'-')}</small></div><b class="num" style="font-size:12px;white-space:nowrap;color:${pal.ink}">${formatRupiah(t.amount)}</b></div>`;
    }).join('');
    return `<div class="category-accordion" style="${catStyle}"><div class="category-accordion-head"><div class="category-accordion-title"><b>${escapeHtml(name)}</b><div class="category-accordion-meta"><small>${sorted.length} transaksi</small><small>${pct}% dari total</small></div><div class="progressbar"><span style="width:${Math.min(100,pct)}%"></span></div></div><div class="category-accordion-amount"><b class="num" style="font-size:13px;color:${pal.ink}">${formatRupiah(total)}</b><button class="mini-btn" type="button" style="background:${pal.bgSoft};border-color:${pal.border};color:${pal.ink}" onclick="toggleReportCategoryDetail(${idx})">Detail</button></div></div><div id="report-cat-detail-${idx}" class="category-accordion-detail hidden">${detailRows}</div></div>`;
  }).join('');
  const list=$('reportDetailList');
  if(!rows.length){list.innerHTML='<div class="empty">Belum ada transaksi</div>';return;}
  list.innerHTML=rows.slice(0,120).map(t=>renderTransactionDetailCard(t)).join('')+(rows.length>120?`<div class="empty">Ditampilkan 120 dari ${rows.length} data</div>`:'');
}
function downloadCsvReportFromFinancePage(){
  const p=getFinanceReportPeriod();
  currentFilter=currentFinanceReportFilter;
  if($('filterStartDate')&&p.start)$('filterStartDate').value=p.start;
  if($('filterEndDate')&&p.end)$('filterEndDate').value=p.end;
  if($('filterStartDateHistory')&&p.start)$('filterStartDateHistory').value=p.start;
  if($('filterEndDateHistory')&&p.end)$('filterEndDateHistory').value=p.end;
  updateFilterUI();
  downloadCsvReport();
}

// =====================================================
// DOWNLOAD REKAP BULANAN XLS
// =====================================================
function downloadXlsMonth(){
  return downloadMonthlyFinanceReport();
}

// =====================================================
// DOWNLOAD LAPORAN KEUANGAN LENGKAP CSV
// =====================================================
function getCsvReportPeriod(){
  const today=getLocalDateString();
  const thisMonth=today.slice(0,7);
  const allDates=(getDashboardTransactions()||[]).map(t=>String(t.date||'')).filter(Boolean).sort();
  if(currentFilter==='today')return {mode:'today',label:`Hari Ini (${today})`,start:today,end:today};
  if(currentFilter==='month')return {mode:'month',label:`Bulan Ini (${thisMonth})`,start:`${thisMonth}-01`,end:getMonthEndDate(thisMonth)};
  if(currentFilter==='range'){
    const s=$('filterStartDate')?$('filterStartDate').value:'';
    const e=$('filterEndDate')?$('filterEndDate').value:'';
    return {mode:'range',label:`Custom (${s||'-'} s.d ${e||'-'})`,start:s,end:e};
  }
  return {mode:'all',label:'Semua Data',start:allDates[0]||today,end:allDates[allDates.length-1]||today};
}
function getMonthEndDate(monthKey){
  const parts=String(monthKey||'').split('-');
  const y=Number(parts[0]||0),m=Number(parts[1]||0);
  if(!y||!m)return getLocalDateString();
  const last=new Date(y,m,0).getDate();
  return `${monthKey}-${String(last).padStart(2,'0')}`;
}
function isDateInCsvPeriod(date,period){
  const d=String(date||'').slice(0,10);
  if(!d)return false;
  if(period.mode==='all')return true;
  if(!period.start||!period.end)return false;
  return d>=period.start&&d<=period.end;
}
function getCsvReportTransactions(period){
  let rows=(getDashboardTransactions()||[]).filter(t=>isDateInCsvPeriod(t.date,period));
  const today=getLocalDateString();
  const todayCovered=isDateInCsvPeriod(today,period);
  const liveToday=getTodayFirebasePreviewTransaction();
  if(todayCovered&&liveToday){
    // Untuk hari berjalan, pakai nilai live Server Pusat agar laporan paling baru dan tidak dobel dengan SERVER LOCK.
    rows=rows.filter(t=>!(t.date===today&&isFirebaseUploaded(t)));
    rows.push({...liveToday,description:'[SERVERPUSAT:'+today+'] Omset Server Pusat Hari Ini'});
  }
  return rows.slice().sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||(Number(a.id)||0)-(Number(b.id)||0));
}
function getCsvTransactionCategory(t){
  if(isDebtIn(t))return 'Pinjam Uang';
  if(isDebtPay(t))return 'Bayar Pokok Hutang';
  if(isCashDrawerAdjustmentTx(t))return t.type==='income'?CASH_DRAWER_PLUS_CATEGORY_NAME:CASH_DRAWER_MINUS_CATEGORY_NAME;
  if(isGoldSellTx(t))return 'Jual Emas -> Kas Utama';
  if(isSaldoAwalTx(t))return SALDO_AWAL_CATEGORY_NAME;
  if(t.type==='income')return isFirebaseUploaded(t)?'Pendapatan Server Pusat':'Pendapatan Manual';
  if(isCashOut(t)){
    const type=getCashOutType(t);
    return type==='qris'?'Cash Out QRIS':type==='tabungan'?'Cash Out Tabungan':'Cash Out Lainnya';
  }
  if(isStockPurchaseTx(t))return STOCK_PURCHASE_CATEGORY_NAME;
  if(isEmergencyFundedTx(t))return `${getExpenseCategoryName(t)} (Dana Darurat)`;
  if(t.type==='expense')return getExpenseCategoryName(t);
  return 'Pengeluaran Bisnis';
}
function getCsvTransactionDescription(t){
  if(isDebtTx(t))return cleanDebtDesc(t.description)||getCsvTransactionCategory(t);
  if(isCashDrawerAdjustmentTx(t))return cleanCashDrawerAdjustmentDesc(t.description)||getCsvTransactionCategory(t);
  if(isCashOut(t))return cleanCashOutDesc(t.description)||getCsvTransactionCategory(t);
  if(isStockPurchaseTx(t))return cleanStockPurchaseDesc(t.description);
  if(isSaldoAwalTx(t))return cleanSaldoAwalDesc(t.description);
  if(isGoldPurchaseTx(t)||isGoldSellTx(t))return cleanGoldDesc(t.description);
  if(isEmergencyFundedTx(t))return cleanEmergencyFundedDesc(t.description);
  if(isLaciFundedTx(t))return cleanLaciFundedDesc(t.description);
  if(isOpsExpense(t))return String(t.description||'').replace(OPS_PREFIX,'');
  return cleanFirebaseDesc(t.description);
}
function getCsvSourceLabel(t){
  if(t&&t.__firebasePreview)return 'Server Pusat Hari Ini (Live)';
  if(isFirebaseUploaded(t))return 'SERVER LOCK';
  if(isStockPurchaseLaciTx(t))return 'Cash Laci Toko';
  if(isStockPurchaseTx(t))return 'Kas Toko / Penghasilan';
  if(isEmergencyFundedTx(t))return 'Dana Darurat (Tidak potong Kas)';
  if(isLaciFundedTx(t))return 'Cash Laci Toko';
  return 'Manual';
}
function buildDailyCsvRows(rows){
  const byDay={};
  rows.forEach(t=>{
    const d=String(t.date||'').slice(0,10)||'-';
    if(!byDay[d])byDay[d]={fbIncome:0,manualIncome:0,saldoAwal:0,businessExpense:0,stockPurchase:0,cashQris:0,cashTabungan:0,cashLainnya:0,opsExpense:0};
    const amount=Number(t.amount||0);
    if(t.type==='income'){
      if(isFirebaseUploaded(t))byDay[d].fbIncome+=amount;
      else if(isSaldoAwalTx(t))byDay[d].saldoAwal+=amount;
      else if(!isPiutangPaymentTx(t)&&!isGoldSellTx(t))byDay[d].manualIncome+=amount;
    }else if(isCashOut(t)){
      const tp=getCashOutType(t);
      if(tp==='qris')byDay[d].cashQris+=amount;
      else if(tp==='tabungan')byDay[d].cashTabungan+=amount;
      else byDay[d].cashLainnya+=amount;
    }else if(isStockPurchaseTx(t)){
      byDay[d].stockPurchase+=amount;
    }else if(t.type==='expense'&&!isEmergencyFundedTx(t)){
      byDay[d].businessExpense+=amount;
      if(isOpsExpense(t))byDay[d].opsExpense+=amount;
    }
  });
  return Object.keys(byDay).sort().map(d=>{
    const r=byDay[d];
    const totalIncome=r.fbIncome+r.manualIncome;
    const totalCashOut=r.cashQris+r.cashTabungan+r.cashLainnya;
    const saldoBersih=totalIncome+r.saldoAwal-r.businessExpense-r.stockPurchase;
    const laba20=computeEstimatedGrossProfit(totalIncome,date=>date===d).totalProfit;
    const labaBersih20=laba20-r.businessExpense;
    return [d,r.fbIncome,r.manualIncome,totalIncome,r.businessExpense,r.opsExpense,r.stockPurchase,r.cashQris,r.cashTabungan,r.cashLainnya,totalCashOut,saldoBersih,laba20,labaBersih20];
  });
}
function csvCell(value){
  const s=value===null||value===undefined?'':String(value);
  return '"'+s.replace(/"/g,'""')+'"';
}
function csvFromRows(rows){return '\ufeff'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n')}
function downloadCsvReport(){
  const period=getCsvReportPeriod();
  if((period.mode==='range')&&(!period.start||!period.end)){showToast('Pilih tanggal custom dulu');return;}
  const rows=getCsvReportTransactions(period);
  const piutangPaymentTotal=rows.filter(t=>t.type==='income'&&isPiutangPaymentTx(t)).reduce((s,t)=>s+Number(t.amount||0),0);
  const csvDatePred=period.mode==='all'?null:(d=>d>=period.start&&d<=period.end);
  const goldSellTotal=rows.filter(t=>t.type==='income'&&isGoldSellTx(t)).reduce((s,t)=>s+Number(t.amount||0),0);
  const saldoAwalTotal=getOpeningBalanceTotal(csvDatePred)+rows.filter(t=>t.type==='income'&&isSaldoAwalTx(t)).reduce((s,t)=>s+Number(t.amount||0),0);
  const realIncomeRows=rows.filter(t=>t.type==='income'&&!isPiutangPaymentTx(t)&&!isGoldSellTx(t)&&!isSaldoAwalTx(t));
  const totalIncome=realIncomeRows.reduce((s,t)=>s+Number(t.amount||0),0);
  const firebaseIncome=realIncomeRows.filter(t=>isFirebaseUploaded(t)).reduce((s,t)=>s+Number(t.amount||0),0);
  const manualIncome=realIncomeRows.filter(t=>!isFirebaseUploaded(t)).reduce((s,t)=>s+Number(t.amount||0),0);
  const businessExpense=rows.filter(t=>isBusinessExpense(t)).reduce((s,t)=>s+Number(t.amount||0),0);
  const stockPurchaseTotal=rows.filter(t=>isStockPurchaseTx(t)).reduce((s,t)=>s+Number(t.amount||0),0);
  const opsExpense=rows.filter(t=>isOpsExpense(t)).reduce((s,t)=>s+Number(t.amount||0),0);
  const cashQris=rows.filter(t=>isCashOut(t)&&getCashOutType(t)==='qris').reduce((s,t)=>s+Number(t.amount||0),0);
  const cashTabungan=rows.filter(t=>isCashOut(t)&&getCashOutType(t)==='tabungan').reduce((s,t)=>s+Number(t.amount||0),0);
  const cashLainnya=rows.filter(t=>isCashOut(t)&&!['qris','tabungan'].includes(getCashOutType(t))).reduce((s,t)=>s+Number(t.amount||0),0);
  const totalCashOut=cashQris+cashTabungan+cashLainnya;
  const debtBorrow=rows.filter(isDebtIn).reduce((s,t)=>s+Number(t.amount||0),0);
  const debtPay=rows.filter(isDebtPay).reduce((s,t)=>s+Number(t.amount||0),0);
  const saldoBersih=totalIncome+piutangPaymentTotal+goldSellTotal+saldoAwalTotal-businessExpense-stockPurchaseTotal;
  const cashSetelahPindah=saldoBersih-totalCashOut;
  const laba20=computeEstimatedGrossProfit(totalIncome,csvDatePred).totalProfit;
  const labaBersih20=laba20-businessExpense;
  const zakatEstimasi=laba20*.025;
  const printedAt=new Date().toLocaleString('id-ID',{timeZone:'Asia/Jakarta'});
  const csvRows=[
    ['LAPORAN KEUANGAN LENGKAP alfajri'],
    ['Periode',period.label],
    ['Rentang Tanggal',period.mode==='all'?'Semua tanggal':`${period.start} s.d ${period.end}`],
    ['Tanggal Export',printedAt],
    ['Jumlah Transaksi',rows.length],
    [],
    ['RINGKASAN UTAMA'],
    ['Keterangan','Nominal (Rp)'],
    ['Total Pendapatan',Math.round(totalIncome)],
    ['Pendapatan Server Pusat',Math.round(firebaseIncome)],
    ['Pendapatan Manual',Math.round(manualIncome)],
    ['Saldo Awal (Bulan Lalu)',Math.round(saldoAwalTotal)],
    ['Pengeluaran Bisnis',Math.round(businessExpense)],
    ['Pengeluaran Operasional Toko',Math.round(opsExpense)],
    ['Belanja Barang Toko (Potong Kas, Bukan Pengeluaran)',Math.round(stockPurchaseTotal)],
    ['Saldo Bersih Usaha',Math.round(saldoBersih)],
    ['Laba 20% dari Pendapatan',Math.round(laba20)],
    ['Laba Bersih 20% Setelah Pengeluaran',Math.round(labaBersih20)],
    ['Zakat Estimasi 2.5% dari Laba 20%',Math.round(zakatEstimasi)],
    [],
    ['RINGKASAN CASH OUT / PINDAH CASH'],
    ['Keterangan','Nominal (Rp)'],
    ['Cash Out QRIS',Math.round(cashQris)],
    ['Cash Out Tabungan',Math.round(cashTabungan)],
    ['Cash Out Lainnya',Math.round(cashLainnya)],
    ['Total Cash Out',Math.round(totalCashOut)],
    ['Cash Setelah QRIS/Tabungan',Math.round(cashSetelahPindah)],
    [],
    ['RINGKASAN HUTANG / MUTASI CASH'],
    ['Keterangan','Nominal (Rp)'],
    ['Pinjaman Uang',Math.round(debtBorrow)],
    ['Bayar Pokok Hutang',Math.round(debtPay)],
    ['Sisa Hutang Aktif Semua Data',Math.round(getDebtSummary().active)],
    [],
    ['REKAP HARIAN'],
    ['Tanggal','Pendapatan Server Pusat (Rp)','Pendapatan Manual (Rp)','Total Pendapatan (Rp)','Pengeluaran Bisnis (Rp)','Ops Toko (Rp)','Belanja Barang Toko (Rp)','Cash Out QRIS (Rp)','Cash Out Tabungan (Rp)','Cash Out Lainnya (Rp)','Total Cash Out (Rp)','Saldo Bersih Usaha (Rp)','Laba 20% (Rp)','Laba Bersih 20% (Rp)'],
    ...buildDailyCsvRows(rows).map(r=>r.map(v=>typeof v==='number'?Math.round(v):v)),
    [],
    ['DETAIL TRANSAKSI'],
    ['No','Tanggal','Deskripsi','Jenis','Kategori','Nominal (Rp)','Sumber','Status'],
    ...rows.map((t,i)=>[
      i+1,
      t.date,
      getCsvTransactionDescription(t),
      t.type==='income'?(isGoldSellTx(t)?'Jual Emas -> Kas Utama':(isSaldoAwalTx(t)?'Saldo Awal (Bulan Lalu)':'Pemasukan')):(isStockPurchaseTx(t)?'Belanja Barang Toko':(isCashOut(t)?'Cash Out / Pindah Cash':(isDebtTx(t)?'Hutang / Mutasi Cash':(isEmergencyFundedTx(t)?'Pengeluaran (Dana Darurat)':'Pengeluaran')))),
      getCsvTransactionCategory(t),
      Math.round(Number(t.amount||0)),
      getCsvSourceLabel(t),
      t.__firebasePreview?'LIVE':(isFirebaseUploaded(t)?'LOCK':(isSaldoAwalTx(t)?'TAMBAH SALDO BERSIH (BUKAN OMZET)':(isStockPurchaseTx(t)?'POTONG SALDO BERSIH (BUKAN PENGELUARAN)':((isCashOut(t)||isDebtTx(t)||isEmergencyFundedTx(t))?'TIDAK DIHITUNG PENGELUARAN KAS':'MANUAL'))))
    ]),
    [],
    ['RIWAYAT ZAKAT DALAM PERIODE'],
    ['Tanggal','Dari Laba (Rp)','Zakat Dibayar (Rp)','Status','Catatan'],
  ];
  const zakatRows=getZakatHistory().filter(z=>isDateInCsvPeriod(String(z.date||'').slice(0,10),period));
  if(zakatRows.length){
    zakatRows.forEach(z=>csvRows.push([z.date,Math.round(getPaidProfitFromZakatRow(z)),Math.round(Number(z.zakatPaid||0)),z.cancelled?'Batal':'Lunas',z.note||'']));
  }else{
    csvRows.push(['Belum ada riwayat zakat dalam periode','','','','']);
  }
  const safeLabel=(period.mode==='all'?'semua':`${period.start}_sd_${period.end}`).replace(/[^0-9A-Za-z_-]/g,'');
  const filename=`alfajri_laporan_keuangan_${safeLabel}.csv`;
  const blob=new Blob([csvFromRows(csvRows)],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=filename;a.click();URL.revokeObjectURL(url);
  showToast(`CSV ${filename} didownload`);
}


// =====================================================
// DOWNLOAD LAPORAN BULANAN XLS LENGKAP
// Isi: Ringkasan total, rekap harian, semua transaksi,
// pendapatan, pengeluaran, cash out, dan zakat bulan terkait.
// Cash Out QRIS/Tabungan tetap masuk data, tapi tidak dihitung
// sebagai pengeluaran bisnis sesuai logika aplikasi.
// =====================================================
function getMonthlyReportTargetMonth(){
  const today=getLocalDateString();
  let targetMonth=today.slice(0,7);
  if(currentFilter==='range'){
    const s=$('filterStartDate')?$('filterStartDate').value:'';
    if(s&&s.length>=7)targetMonth=s.slice(0,7);
  }
  return targetMonth;
}
function getMonthlyReportMonthLabel(monthKey){
  const parts=String(monthKey||'').split('-');
  const y=parts[0]||'';
  const m=Number(parts[1]||0);
  const names=['','Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
  return `${names[m]||monthKey} ${y}`.trim();
}
function getMonthlyReportRows(monthKey){
  let rows=(getDashboardTransactions()||[]).filter(t=>String(t.date||'').startsWith(monthKey));
  const today=getLocalDateString();
  const liveToday=getTodayFirebasePreviewTransaction();
  if(liveToday&&String(liveToday.date||'').startsWith(monthKey)){
    rows=rows.filter(t=>!(t.date===today&&isFirebaseUploaded(t)));
    rows.push({...liveToday,description:'[SERVERPUSAT:'+today+'] Omset Server Pusat Hari Ini'});
  }
  return rows.slice().sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||(Number(a.id)||0)-(Number(b.id)||0));
}
function getMonthlyReportCategory(t){
  if(isDebtIn(t))return 'Pinjam Uang';
  if(isDebtPay(t))return 'Bayar Pokok Hutang';
  if(isCashDrawerAdjustmentTx(t))return t.type==='income'?CASH_DRAWER_PLUS_CATEGORY_NAME:CASH_DRAWER_MINUS_CATEGORY_NAME;
  if(isGoldSellTx(t))return 'Jual Emas -> Kas Utama';
  if(t.type==='income')return isFirebaseUploaded(t)?(t.__firebasePreview?'Pendapatan Server Pusat Live':'Pendapatan SERVER LOCK'):'Pendapatan Manual';
  if(isCashOut(t)){
    const type=getCashOutType(t);
    if(type==='qris')return 'Cash Out QRIS';
    if(type==='tabungan')return 'Cash Out Tabungan';
    return 'Cash Out Lainnya';
  }
  if(isStockPurchaseTx(t))return STOCK_PURCHASE_CATEGORY_NAME;
  if(isEmergencyFundedTx(t))return `${getExpenseCategoryName(t)} (Dana Darurat)`;
  if(t.type==='expense')return getExpenseCategoryName(t);
  return 'Pengeluaran Bisnis';
}
function getMonthlyReportDesc(t){
  if(isDebtTx(t))return cleanDebtDesc(t.description)||getMonthlyReportCategory(t);
  if(isCashDrawerAdjustmentTx(t))return cleanCashDrawerAdjustmentDesc(t.description)||getMonthlyReportCategory(t);
  if(isCashOut(t))return cleanCashOutDesc(t.description)||getMonthlyReportCategory(t);
  if(isStockPurchaseTx(t))return cleanStockPurchaseDesc(t.description);
  if(isSaldoAwalTx(t))return cleanSaldoAwalDesc(t.description);
  if(isGoldPurchaseTx(t)||isGoldSellTx(t))return cleanGoldDesc(t.description);
  if(isEmergencyFundedTx(t))return cleanEmergencyFundedDesc(t.description);
  if(isLaciFundedTx(t))return cleanLaciFundedDesc(t.description);
  if(isOpsExpense(t))return String(t.description||'').replace(OPS_PREFIX,'');
  return cleanFirebaseDesc(t.description);
}
function getMonthlyReportSource(t){
  if(t&&t.__firebasePreview)return 'Server Pusat Hari Ini (Live)';
  if(isFirebaseUploaded(t))return 'SERVER LOCK / Supabase';
  if(isStockPurchaseLaciTx(t))return 'Cash Laci Toko';
  if(isStockPurchaseTx(t))return 'Kas Toko / Penghasilan';
  if(isEmergencyFundedTx(t))return 'Dana Darurat (Tidak potong Kas)';
  if(isLaciFundedTx(t))return 'Cash Laci Toko';
  return 'Manual';
}
function makeSheetFromAoa(data,cols,currencyCols,autoFilterRef){
  const ws=XLSX.utils.aoa_to_sheet(data);
  if(cols)ws['!cols']=cols.map(w=>({wch:w}));
  if(autoFilterRef)ws['!autofilter']={ref:autoFilterRef};
  if(ws['!ref']){
    const range=XLSX.utils.decode_range(ws['!ref']);
    for(let R=range.s.r;R<=range.e.r;R++){
      for(let C=range.s.c;C<=range.e.c;C++){
        const addr=XLSX.utils.encode_cell({r:R,c:C});
        const cell=ws[addr];
        if(!cell)continue;
        if(typeof cell.v==='number'){
          if(currencyCols&&currencyCols.includes(C))cell.z='#,##0';
          else cell.z='0';
        }
      }
    }
  }
  return ws;
}
function sumAmount(rows){return rows.reduce((s,t)=>s+Number(t.amount||0),0)}
function buildMonthlyDailyRows(rows){
  const byDay={};
  rows.forEach(t=>{
    const d=String(t.date||'').slice(0,10)||'-';
    if(!byDay[d])byDay[d]={fbLock:0,fbLive:0,manualIncome:0,saldoAwal:0,ops:0,expenseOther:0,stockPurchase:0,cashQris:0,cashTabungan:0,cashLainnya:0,count:0};
    byDay[d].count++;
    const amount=Number(t.amount||0);
    if(t.type==='income'){
      if(t.__firebasePreview)byDay[d].fbLive+=amount;
      else if(isFirebaseUploaded(t))byDay[d].fbLock+=amount;
      else if(isSaldoAwalTx(t))byDay[d].saldoAwal+=amount;
      else if(!isPiutangPaymentTx(t)&&!isGoldSellTx(t))byDay[d].manualIncome+=amount;
    }else if(isCashOut(t)){
      const type=getCashOutType(t);
      if(type==='qris')byDay[d].cashQris+=amount;
      else if(type==='tabungan')byDay[d].cashTabungan+=amount;
      else byDay[d].cashLainnya+=amount;
    }else if(isStockPurchaseTx(t)){
      byDay[d].stockPurchase+=amount;
    }else if(isOpsExpense(t)){
      byDay[d].ops+=amount;
    }else if(t.type==='expense'&&!isEmergencyFundedTx(t)){
      byDay[d].expenseOther+=amount;
    }
  });
  return Object.keys(byDay).sort().map(d=>{
    const r=byDay[d];
    const totalIncome=r.fbLock+r.fbLive+r.manualIncome;
    const totalExpense=r.ops+r.expenseOther;
    const totalCashOut=r.cashQris+r.cashTabungan+r.cashLainnya;
    const saldoBersih=totalIncome+r.saldoAwal-totalExpense-r.stockPurchase;
    const cashSetelahPindah=saldoBersih-totalCashOut;
    const laba20=computeEstimatedGrossProfit(totalIncome,date=>date===d).totalProfit;
    const labaBersih20=laba20-totalExpense;
    return [d,r.fbLock,r.fbLive,r.manualIncome,totalIncome,r.ops,r.expenseOther,totalExpense,r.stockPurchase,r.cashQris,r.cashTabungan,r.cashLainnya,totalCashOut,saldoBersih,cashSetelahPindah,laba20,labaBersih20,r.count];
  });
}
// DOWNLOAD DETAIL KATEGORI PENGELUARAN XLS
function downloadExpenseByCategoryDetailXls(){
  if(typeof XLSX==='undefined'){showToast('Library XLS belum siap, coba lagi');return;}
  const p=getFinanceReportPeriod();
  const rows=getFinanceReportRows();
  const expenses=rows.filter(t=>isBusinessExpense(t));
  if(expenses.length===0){
    showToast('Tidak ada pengeluaran pada periode ini');
    return;
  }
  
  const byCat={};
  expenses.forEach(t=>{
    const nm=getExpenseCategoryName(t);
    if(!byCat[nm])byCat[nm]=[];
    byCat[nm].push(t);
  });
  
  const data=[];
  data.push(['LAPORAN PENGELUARAN PER KATEGORI']);
  data.push(['Periode:', p.mode==='range'?`${p.start||'-'} s.d ${p.end||'-'}`:p.label]);
  data.push(['Waktu Download:', typeof getWibDateTimeString==='function'?getWibDateTimeString():new Date().toLocaleString()]);
  data.push([]);
  
  data.push(['Kategori', 'Detail', 'Nominal (Rp)']);
  
  let grandTotal=0;
  
  Object.keys(byCat).sort().forEach(cat=>{
    let catTotal=0;
    byCat[cat].sort((a,b)=>String(a.date).localeCompare(String(b.date))).forEach((t)=>{
      const amt=Math.round(Number(t.amount||0));
      catTotal+=amt;
      data.push([cat, getMonthlyReportDesc(t), amt]);
    });
    data.push(['SUBTOTAL '+cat.toUpperCase(), '', catTotal]);
    data.push(['','','']); // Baris kosong supaya rapih per kategori
    grandTotal+=catTotal;
  });
  
  data.push(['GRAND TOTAL', '', grandTotal]);
  
  const ws=makeSheetFromAoa(data,[25,55,20],[2],null);
  
  if(!ws['!merges']) ws['!merges']=[];
  ws['!merges'].push({s:{r:0,c:0},e:{r:0,c:2}});
  ws['!merges'].push({s:{r:1,c:1},e:{r:1,c:2}});
  ws['!merges'].push({s:{r:2,c:1},e:{r:2,c:2}});
  
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,ws,'Detail Kategori');
  
  const safeTitle=(p.mode==='range'?`${p.start||'x'}_sd_${p.end||'y'}`:p.label).replace(/[^0-9A-Za-z_-]/g,'_');
  const filename=`alfajri_detail_kategori_${safeTitle}.xlsx`;
  XLSX.writeFile(wb,filename,{bookType:'xlsx'});
  showToast(`Laporan Detail Kategori XLS didownload`);
}

async function downloadMonthlyFinanceReport(){
  if(typeof XLSX==='undefined'){
    showToast('Menyiapkan pustaka Excel...');
    const loaded = await new Promise(res=>{
      const s=document.createElement('script');
      s.src='https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
      s.onload=()=>res(true);
      s.onerror=()=>{
        const s2=document.createElement('script');
        s2.src='https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
        s2.onload=()=>res(true);
        s2.onerror=()=>res(false);
        document.head.appendChild(s2);
      };
      document.head.appendChild(s);
    });
    if(!loaded || typeof XLSX==='undefined'){
      showToast('Gagal memuat pustaka XLS. Silakan periksa koneksi internet.', true);
      return;
    }
  }

  const period = typeof getCsvReportPeriod==='function' ? getCsvReportPeriod() : { mode:'month', label:'Bulan Ini', start:getLocalDateString().slice(0,7)+'-01', end:getLocalDateString() };
  let targetMonth = getMonthlyReportTargetMonth();
  let monthLabel = getMonthlyReportMonthLabel(targetMonth);
  let startDate = `${targetMonth}-01`;
  let endDate = getMonthEndDate(targetMonth);

  // Jika sedang aktif filter Custom Range atau Semua, sesuaikan periode laporan
  if(currentFilter === 'range' && period.start && period.end){
    startDate = period.start;
    endDate = period.end;
    monthLabel = period.label;
  } else if(currentFilter === 'all'){
    monthLabel = 'Semua Periode Data';
    startDate = period.start || 'Awal';
    endDate = period.end || 'Akhir';
  }

  let rows = [];
  if(currentFilter === 'all'){
    rows = (getDashboardTransactions()||[]).slice().sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||(Number(a.id)||0)-(Number(b.id)||0));
  } else if(currentFilter === 'range' && period.start && period.end){
    rows = (getDashboardTransactions()||[]).filter(t=>isDateInCsvPeriod(t.date, period)).slice().sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||(Number(a.id)||0)-(Number(b.id)||0));
  } else {
    rows = getMonthlyReportRows(targetMonth);
  }

  const piutangPayRows=rows.filter(t=>t.type==='income'&&isPiutangPaymentTx(t));
  const goldSellRows=rows.filter(t=>t.type==='income'&&isGoldSellTx(t));
  const saldoAwalRows=rows.filter(t=>t.type==='income'&&isSaldoAwalTx(t));
  const incomeRows=rows.filter(t=>t.type==='income'&&!isPiutangPaymentTx(t)&&!isGoldSellTx(t)&&!isSaldoAwalTx(t));
  const firebaseLockIncomeRows=incomeRows.filter(t=>isFirebaseUploaded(t)&&!t.__firebasePreview);
  const firebaseLiveIncomeRows=incomeRows.filter(t=>t.__firebasePreview);
  const manualIncomeRows=incomeRows.filter(t=>!isFirebaseUploaded(t));
  const businessExpenseRows=rows.filter(t=>isBusinessExpense(t));
  const stockPurchaseRows=rows.filter(t=>isStockPurchaseTx(t));
  const opsRows=rows.filter(t=>isOpsExpense(t));
  const otherExpenseRows=businessExpenseRows.filter(t=>!isOpsExpense(t));
  const cashOutRows=rows.filter(t=>isCashOut(t));
  const cashQrisRows=cashOutRows.filter(t=>getCashOutType(t)==='qris');
  const cashTabunganRows=cashOutRows.filter(t=>getCashOutType(t)==='tabungan');
  const cashLainnyaRows=cashOutRows.filter(t=>!['qris','tabungan'].includes(getCashOutType(t)));
  const debtRows=rows.filter(isDebtTx);
  const debtBorrowRows=debtRows.filter(isDebtIn);
  const debtPayRows=debtRows.filter(isDebtPay);
  const zakatRows=getZakatHistory().filter(z=>String(z.date||'').slice(0,7)===targetMonth);

  const totalIncome=sumAmount(incomeRows);
  const piutangPayTotal=sumAmount(piutangPayRows);
  const excelDatePred=currentFilter==='all'?null:((currentFilter==='range'&&period.start&&period.end)?(d=>d>=period.start&&d<=period.end):(d=>d.startsWith(targetMonth)));
  const goldSellTotal=sumAmount(goldSellRows);
  const saldoAwalTableRows=getOpeningBalances().filter(r=>!excelDatePred||excelDatePred(String(r.date||'').slice(0,10)));
  const saldoAwalTotal=sumAmount(saldoAwalTableRows)+sumAmount(saldoAwalRows);
  const firebaseLockIncome=sumAmount(firebaseLockIncomeRows);
  const firebaseLiveIncome=sumAmount(firebaseLiveIncomeRows);
  const manualIncome=sumAmount(manualIncomeRows);
  const totalExpense=sumAmount(businessExpenseRows);
  const stockPurchaseTotal=sumAmount(stockPurchaseRows);
  const opsExpense=sumAmount(opsRows);
  const otherExpense=sumAmount(otherExpenseRows);
  const cashQris=sumAmount(cashQrisRows);
  const cashTabungan=sumAmount(cashTabunganRows);
  const cashLainnya=sumAmount(cashLainnyaRows);
  const totalCashOut=cashQris+cashTabungan+cashLainnya;
  const debtBorrow=sumAmount(debtBorrowRows);
  const debtPay=sumAmount(debtPayRows);
  const debtActive=getDebtSummary().active;
  const saldoBersih=totalIncome+piutangPayTotal+goldSellTotal+saldoAwalTotal-totalExpense-stockPurchaseTotal;
  const cashSetelahPindah=saldoBersih-totalCashOut;
  const labaBreakdown=computeEstimatedGrossProfit(totalIncome,excelDatePred);
  const laba20=labaBreakdown.totalProfit;
  const labaBersih20=laba20-totalExpense;
  const zakatEstimasi=laba20*.025;
  const zakatDibayar=zakatRows.filter(z=>!z.cancelled).reduce((s,z)=>s+Number(z.zakatPaid||0),0);
  const printedAt=new Date().toLocaleString('id-ID',{timeZone:'Asia/Jakarta'});

  const wb=XLSX.utils.book_new();
  wb.Props={Title:`Laporan Bulanan alfajri ${monthLabel}`,Subject:'Laporan Keuangan Bulanan',Author:'alfajri Finance',CreatedDate:new Date()};

  const summaryData=[
    ['LAPORAN KEUANGAN BULANAN ALFAJRI'],
    ['Bulan',monthLabel],
    ['Periode',`${startDate} s.d ${endDate}`],
    ['Tanggal Download',printedAt],
    ['Total Baris Data',rows.length],
    [],
    ['RINGKASAN TOTAL BULANAN'],
    ['Keterangan','Nominal (Rp)','Catatan'],
    ['Pendapatan Bulanan',totalIncome,'Server Pusat + manual'],
    ['Pendapatan SERVER LOCK',firebaseLockIncome,'Data Server Pusat yang sudah sync ke Supabase'],
    ['Pendapatan Server Pusat Hari Ini Live',firebaseLiveIncome,'Masuk agar omset hari ini tidak kosong / tidak tertinggal'],
    ['Pendapatan Manual',manualIncome,'Input manual'],
    ['Saldo Awal (Bulan Lalu)',saldoAwalTotal,'Modal bawaan bulan lalu (menambah Saldo Bersih, bukan omzet/laba/zakat)'],
    ['Pengeluaran Bulanan',totalExpense,'Tidak termasuk Cash Out QRIS/Tabungan & Belanja Barang Toko'],
    ['Operasional Toko',opsExpense,'Termasuk di Pengeluaran Bulanan'],
    ['Pengeluaran Lainnya',otherExpense,'Pengeluaran manual selain operasional'],
    ['Belanja Barang Toko',stockPurchaseTotal,'Kulakan barang toko (potong Saldo Bersih, tidak masuk Pengeluaran)'],
    ['Saldo Bersih Bulanan',saldoBersih,'Pendapatan + Saldo Awal - Pengeluaran - Belanja Barang Toko'],
    ['Laba 20% dari Pendapatan',laba20,'20% × Pendapatan Bulanan'],
    ['Laba Bersih 20% Setelah Pengeluaran',labaBersih20,'Laba 20% - Pengeluaran Bulanan'],
    ['Zakat Estimasi',zakatEstimasi,'2.5% × Laba 20%'],
    ['Zakat Dibayar Bulan Ini',zakatDibayar,'Hanya riwayat zakat yang tidak batal'],
    [],
    ['RINGKASAN CASH OUT / PINDAH CASH'],
    ['Keterangan','Nominal (Rp)','Catatan'],
    ['Cash Out QRIS',cashQris,'Tidak dihitung sebagai pengeluaran bisnis'],
    ['Cash Out Tabungan',cashTabungan,'Tidak dihitung sebagai pengeluaran bisnis'],
    ['Cash Out Lainnya',cashLainnya,'Tidak dihitung sebagai pengeluaran bisnis'],
    ['Total Cash Out',totalCashOut,'QRIS + Tabungan + Lainnya'],
    ['Cash Setelah Pindah QRIS/Tabungan',cashSetelahPindah,'Saldo Bersih - Total Cash Out'],
    [],
    ['RINGKASAN HUTANG / MUTASI CASH'],
    ['Keterangan','Nominal (Rp)','Catatan'],
    ['Pinjaman Uang Bulan Ini',debtBorrow,'Menambah cash, tidak masuk pendapatan'],
    ['Bayar Pokok Hutang Bulan Ini',debtPay,'Mengurangi cash, tidak masuk pengeluaran'],
    ['Sisa Hutang Aktif Saat Export',debtActive,'Total pinjam semua data - bayar pokok semua data'],
    [],
    ['JUMLAH DATA'],
    ['Jenis Data','Jumlah Baris','Total (Rp)'],
    ['Pendapatan',incomeRows.length,totalIncome],
    ['Pengeluaran Bisnis',businessExpenseRows.length,totalExpense],
    ['Belanja Barang Toko',stockPurchaseRows.length,stockPurchaseTotal],
    ['Cash Out',cashOutRows.length,totalCashOut],
    ['Hutang / Mutasi Cash',debtRows.length,debtBorrow-debtPay],
    ['Zakat',zakatRows.length,zakatDibayar],
    ['Semua Transaksi',rows.length,'']
  ];
  const wsSummary=makeSheetFromAoa(summaryData,[38,22,48],[1,2],null);
  wsSummary['!merges']=[{s:{r:0,c:0},e:{r:0,c:2}}];
  XLSX.utils.book_append_sheet(wb,wsSummary,'Ringkasan');

  const dailyRows=buildMonthlyDailyRows(rows);
  const dailyHeader=[['Tanggal','SERVER LOCK (Rp)','Server Pusat Live (Rp)','Manual (Rp)','Total Pendapatan (Rp)','Ops Toko (Rp)','Pengeluaran Lainnya (Rp)','Total Pengeluaran (Rp)','Belanja Barang Toko (Rp)','QRIS (Rp)','Tabungan (Rp)','Cash Out Lainnya (Rp)','Total Cash Out (Rp)','Saldo Bersih (Rp)','Cash Setelah Pindah (Rp)','Laba 20% (Rp)','Laba Bersih 20% (Rp)','Jumlah Data']];
  const dailyTotals=['TOTAL'];
  for(let c=1;c<18;c++)dailyTotals[c]=dailyRows.reduce((ss,r)=>ss+Number(r[c]||0),0);
  const dailyData=[...dailyHeader,...dailyRows,[],dailyTotals];
  const wsDaily=makeSheetFromAoa(dailyData,[13,18,18,16,21,16,23,22,22,14,16,22,19,18,23,17,22,12],[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16],'A1:R1');
  XLSX.utils.book_append_sheet(wb,wsDaily,'Rekap Harian');

  const detailData=[
    ['No','Tanggal','Deskripsi','Jenis','Kategori','Sumber','Nominal (Rp)','Status / Catatan'],
    ...(rows.length?rows.map((t,i)=>[
      i+1,
      t.date,
      getMonthlyReportDesc(t),
      t.type==='income'?(isGoldSellTx(t)?'Jual Emas -> Kas Utama':(isSaldoAwalTx(t)?'Saldo Awal (Bulan Lalu)':'Pemasukan')):(isStockPurchaseTx(t)?'Belanja Barang Toko':(isCashOut(t)?'Cash Out / Pindah Cash':(isDebtTx(t)?'Hutang / Mutasi Cash':(isEmergencyFundedTx(t)?'Pengeluaran (Dana Darurat)':'Pengeluaran')))),
      getMonthlyReportCategory(t),
      getMonthlyReportSource(t),
      Math.round(Number(t.amount||0)),
      t.__firebasePreview?'LIVE SERVER HARI INI':(isFirebaseUploaded(t)?'SERVER LOCK':(isSaldoAwalTx(t)?'TAMBAH SALDO BERSIH (BUKAN OMZET)':(isStockPurchaseTx(t)?'POTONG SALDO BERSIH (BUKAN PENGELUARAN)':((isCashOut(t)||isDebtTx(t)||isEmergencyFundedTx(t))?'TIDAK DIHITUNG PENGELUARAN KAS':'MANUAL'))))
    ]):[['Belum ada data bulan ini','','','','','','','']]),
    [],
    ['','','','','','TOTAL PENDAPATAN',totalIncome,''],
    ['','','','','','SALDO AWAL (BULAN LALU)',saldoAwalTotal,''],
    ['','','','','','TOTAL PENGELUARAN',totalExpense,''],
    ['','','','','','TOTAL BELANJA BARANG TOKO',stockPurchaseTotal,''],
    ['','','','','','TOTAL CASH OUT',totalCashOut,''],
    ['','','','','','SALDO BERSIH',saldoBersih,'']
  ];
  const wsDetail=makeSheetFromAoa(detailData,[6,13,42,22,24,24,18,34],[6],'A1:H1');
  XLSX.utils.book_append_sheet(wb,wsDetail,'Semua Transaksi');

  const pendapatanData=[
    ['No','Tanggal','Deskripsi','Kategori','Sumber','Nominal (Rp)'],
    ...(incomeRows.length?incomeRows.map((t,i)=>[i+1,t.date,getMonthlyReportDesc(t),getMonthlyReportCategory(t),getMonthlyReportSource(t),Math.round(Number(t.amount||0))]):[['Belum ada pendapatan bulan ini','','','','','']]),
    [],
    ['','','','TOTAL SERVER LOCK','',firebaseLockIncome],
    ['','','','TOTAL SERVER LIVE','',firebaseLiveIncome],
    ['','','','TOTAL MANUAL','',manualIncome],
    ['','','','TOTAL PENDAPATAN','',totalIncome]
  ];
  const wsIncome=makeSheetFromAoa(pendapatanData,[6,13,42,26,24,18],[5],'A1:F1');
  XLSX.utils.book_append_sheet(wb,wsIncome,'Pendapatan');

  const pengeluaranData=[
    ['No','Tanggal','Deskripsi','Kategori','Sumber','Nominal (Rp)'],
    ...(businessExpenseRows.length?businessExpenseRows.map((t,i)=>[i+1,t.date,getMonthlyReportDesc(t),getMonthlyReportCategory(t),getMonthlyReportSource(t),Math.round(Number(t.amount||0))]):[['Belum ada pengeluaran bulan ini','','','','','']]),
    [],
    ['','','','TOTAL OPERASIONAL TOKO','',opsExpense],
    ['','','','TOTAL PENGELUARAN LAINNYA','',otherExpense],
    ['','','','TOTAL PENGELUARAN BULANAN','',totalExpense]
  ];
  const wsExpense=makeSheetFromAoa(pengeluaranData,[6,13,42,28,24,18],[5],'A1:F1');
  XLSX.utils.book_append_sheet(wb,wsExpense,'Pengeluaran');


  const expenseByCategory={};
  businessExpenseRows.forEach(t=>{const nm=getExpenseCategoryName(t);expenseByCategory[nm]=(expenseByCategory[nm]||0)+Number(t.amount||0)});
  const categoryData=[
    ['No','Kategori','Total (Rp)','Persentase dari Pengeluaran'],
    ...Object.entries(expenseByCategory).sort((a,b)=>b[1]-a[1]).map(([name,total],i)=>[i+1,name,Math.round(total),totalExpense?Math.round((total/totalExpense)*100)+'%':'0%']),
    [],
    ['','','TOTAL',Math.round(totalExpense)]
  ];
  const wsCategory=makeSheetFromAoa(categoryData,[6,30,18,26],[2,3],'A1:D1');
  XLSX.utils.book_append_sheet(wb,wsCategory,'Kategori Pengeluaran');

  const cashOutData=[
    ['No','Tanggal','Keterangan','Jenis Cash Out','Sumber','Nominal (Rp)','Catatan'],
    ...(cashOutRows.length?cashOutRows.map((t,i)=>[i+1,t.date,getMonthlyReportDesc(t),getMonthlyReportCategory(t),getMonthlyReportSource(t),Math.round(Number(t.amount||0)),'Tidak dihitung pengeluaran bisnis']):[['Belum ada cash out bulan ini','','','','','','']]),
    [],
    ['','','','TOTAL QRIS','',cashQris,''],
    ['','','','TOTAL TABUNGAN','',cashTabungan,''],
    ['','','','TOTAL LAINNYA','',cashLainnya,''],
    ['','','','TOTAL CASH OUT','',totalCashOut,'']
  ];
  const wsCash=makeSheetFromAoa(cashOutData,[6,13,38,24,24,18,34],[5],'A1:G1');
  XLSX.utils.book_append_sheet(wb,wsCash,'Cash Out');

  const stockPurchaseSheetData=[
    ['No','Tanggal','Deskripsi','Sumber','Nominal (Rp)','Catatan'],
    ...(stockPurchaseRows.length?stockPurchaseRows.map((t,i)=>[i+1,t.date,getMonthlyReportDesc(t),getMonthlyReportSource(t),Math.round(Number(t.amount||0)),'Potong Saldo Bersih, tidak dihitung pengeluaran operasional']):[['Belum ada belanja barang toko bulan ini','','','','','']]),
    [],
    ['','','','TOTAL BELANJA BARANG TOKO',stockPurchaseTotal,'']
  ];
  const wsStockPurchase=makeSheetFromAoa(stockPurchaseSheetData,[6,13,42,26,18,46],[4],'A1:F1');
  XLSX.utils.book_append_sheet(wb,wsStockPurchase,'Belanja Toko');

  const debtData=[
    ['No','Tanggal','Keterangan','Jenis','Nominal (Rp)','Catatan'],
    ...(debtRows.length?debtRows.map((t,i)=>[i+1,t.date,getMonthlyReportDesc(t),isDebtIn(t)?'Pinjam Uang':'Bayar Pokok Hutang',Math.round(Number(t.amount||0)),'Tidak dihitung pendapatan / pengeluaran / laba / zakat']):[['Belum ada hutang bulan ini','','','','','']]),
    [],
    ['','','TOTAL PINJAM','',debtBorrow,''],
    ['','','TOTAL BAYAR POKOK','',debtPay,''],
    ['','','SISA HUTANG AKTIF','',debtActive,'']
  ];
  const wsDebt=makeSheetFromAoa(debtData,[6,13,40,24,18,44],[4],'A1:F1');
  XLSX.utils.book_append_sheet(wb,wsDebt,'Hutang');

  const zakatData=[
    ['No','Tanggal','Dari Laba (Rp)','Zakat Dibayar (Rp)','Status','Catatan'],
    ...(zakatRows.length?zakatRows.map((z,i)=>[i+1,z.date,Math.round(getPaidProfitFromZakatRow(z)),Math.round(Number(z.zakatPaid||0)),z.cancelled?'Batal':'Lunas',z.note||'']):[['Belum ada riwayat zakat bulan ini','','','','','']]),
    [],
    ['','','TOTAL ZAKAT DIBAYAR',zakatDibayar,'',''],
    ['','','ZAKAT ESTIMASI BULAN INI',zakatEstimasi,'','']
  ];
  const wsZakat=makeSheetFromAoa(zakatData,[6,22,20,20,14,48],[2,3],'A1:F1');
  XLSX.utils.book_append_sheet(wb,wsZakat,'Zakat');

  // SHEET PIUTANG (RECEIVABLES)
  try {
    const rRows = Array.isArray(receivables) ? receivables : [];
    const piutangData = [
      ['No', 'Tanggal', 'Nama Peminjam', 'Nominal Piutang (Rp)', 'Sudah Dibayar (Rp)', 'Sisa Piutang (Rp)', 'Status', 'Jatuh Tempo', 'Catatan'],
      ...(rRows.length ? rRows.map((r, i) => [
        i + 1,
        r.date || r.created_at ? String(r.date || r.created_at).slice(0, 10) : '-',
        r.name || '-',
        Math.round(Number(r.amount || 0)),
        Math.round(Number(r.paid_amount || 0)),
        Math.round(Number(r.amount || 0) - Number(r.paid_amount || 0)),
        r.status === 'paid' ? 'Lunas' : 'Belum Lunas',
        r.due_date || '-',
        r.note || ''
      ]) : [['Belum ada data piutang', '', '', '', '', '', '', '', '']]),
      [],
      ['', '', 'TOTAL PIUTANG', rRows.reduce((s, r) => s + Number(r.amount || 0), 0), rRows.reduce((s, r) => s + Number(r.paid_amount || 0), 0), rRows.reduce((s, r) => s + (Number(r.amount || 0) - Number(r.paid_amount || 0)), 0), '', '', '']
    ];
    const wsPiutang = makeSheetFromAoa(piutangData, [6, 14, 26, 20, 20, 20, 15, 15, 30], [3, 4, 5], 'A1:I1');
    XLSX.utils.book_append_sheet(wb, wsPiutang, 'Buku Piutang');
  } catch(e) { console.warn('Gagal append sheet piutang:', e); }

  // SHEET AUTODEBET & KATEGORI (PROTECTED TABLES)
  try {
    const adRows = rows.filter(t => isAutoQrisCashOut(t) || String(t.description||'').toLowerCase().includes('autodebet'));
    const autodebetData = [
      ['PENGATURAN & RIWAYAT AUTODEBET (auto_debit_settings)'],
      ['Status Autodebet', autoDebitSettings?.enabled ? 'Aktif' : 'Nonaktif'],
      ['Nominal Autodebet Harian', Number(autoDebitSettings?.amount || 0)],
      ['Terakhir Dijalankan', autoDebitSettings?.last_run_date || '-'],
      [],
      ['No', 'Tanggal', 'Keterangan', 'Nominal (Rp)', 'Sumber'],
      ...(adRows.length ? adRows.map((t, i) => [
        i + 1,
        t.date,
        cleanCashOutDesc(t.description) || 'Autodebet',
        Math.round(Number(t.amount || 0)),
        getMonthlyReportSource(t)
      ]) : [['Belum ada mutasi autodebet pada periode ini', '', '', '', '']]),
      [],
      ['', '', 'TOTAL AUTODEBET PERIODE INI', adRows.reduce((s, t) => s + Number(t.amount || 0), 0), '']
    ];
    const wsAutoDebit = makeSheetFromAoa(autodebetData, [6, 14, 38, 20, 20], [3], null);
    XLSX.utils.book_append_sheet(wb, wsAutoDebit, 'Autodebet');
  } catch(e) { console.warn('Gagal append sheet autodebet:', e); }

  // SHEET DANA DARURAT & TABUNGAN EMAS (PROTECTED TABLES)
  try {
    const efTotals = getEmergencyFundTotals();
    const efRows = (efTotals.rows || []).map((r, i) => [
      i + 1,
      r.date,
      r.kind === 'out' ? 'Terpakai' : 'Masuk',
      r.target_type === 'gold' ? 'Beli Emas' : (r.is_auto_target ? 'Nabung 5%' : (r.target_type === 'topup' ? 'Top Up Kas' : (r.target_type === 'saldo_awal' ? 'Saldo Awal' : 'Belanja'))),
      r.description || '-',
      Math.round(Number(r.amount || 0))
    ]);
    const efSheetData = [
      ['BUKU DANA DARURAT PERMANEN (emergency_fund_entries)'],
      ['Saldo Saat Ini', efTotals.balance],
      ['Total Masuk', efTotals.totalIn],
      ['Total Terpakai', efTotals.totalOut],
      [],
      ['No', 'Tanggal', 'Arah', 'Jenis', 'Keterangan', 'Nominal (Rp)'],
      ...(efRows.length ? efRows : [['Belum ada data Dana Darurat', '', '', '', '', '']])
    ];
    XLSX.utils.book_append_sheet(wb, makeSheetFromAoa(efSheetData, [6, 14, 14, 16, 42, 18], [5], null), 'Dana Darurat');

    const gSum = getGoldSummary();
    const gPrice = getActiveGoldPrice();
    const gRows = (gSum.rows || []).map((r, i) => [
      i + 1,
      r.date,
      r.entry_type === 'sell' ? 'Jual -> Kas Utama' : 'Beli Emas',
      r.entry_type === 'sell' ? 'Masuk Kas Utama' : (r.funding_source === 'emergency_fund' ? 'Dana Darurat' : 'Kas Utama'),
      Number(r.gram || 0),
      Math.round(Number(r.price_per_gram || 0)),
      Math.round(Number(r.total_payment || 0)),
      r.description || '-'
    ]);
    const goldSheetData = [
      ['TABUNGAN EMAS PERMANEN (gold_purchases)'],
      ['Sisa Emas (gr)', gSum.remainingGram],
      ['Harga Emas Acuan / gr', gPrice],
      ['Nilai Realtime Sisa Emas (Rp)', gPrice > 0 ? Math.round(gSum.remainingGram * gPrice) : 0],
      ['Total Dibeli (gr)', gSum.totalBoughtGram],
      ['Total Terjual (gr)', gSum.totalSoldGram],
      [],
      ['No', 'Tanggal', 'Tipe', 'Sumber / Tujuan', 'Gram', 'Harga/gr (Rp)', 'Total (Rp)', 'Keterangan'],
      ...(gRows.length ? gRows : [['Belum ada data emas', '', '', '', '', '', '', '']])
    ];
    XLSX.utils.book_append_sheet(wb, makeSheetFromAoa(goldSheetData, [6, 14, 18, 20, 12, 18, 18, 38], [5, 6], null), 'Tabungan Emas');

    const obAll = getOpeningBalances();
    const obSheetRows = obAll.map((r, i) => [
      i + 1,
      r.date,
      cleanSaldoAwalDesc(r.description),
      Math.round(Number(r.amount || 0)),
      'Kebal Reset Bulanan · Tidak masuk Omzet/Laba/Zakat'
    ]);
    const obSheetData = [
      ['SALDO AWAL BULAN LALU PERMANEN (opening_balances)'],
      ['Total Saldo Awal Aktif', getOpeningBalanceTotal(null)],
      [],
      ['No', 'Tanggal', 'Keterangan', 'Nominal (Rp)', 'Catatan'],
      ...(obSheetRows.length ? obSheetRows : [['Belum ada data Saldo Awal', '', '', '', '']])
    ];
    XLSX.utils.book_append_sheet(wb, makeSheetFromAoa(obSheetData, [6, 14, 38, 18, 44], [3], null), 'Saldo Awal');
  } catch(e) { console.warn('Gagal append sheet Dana Darurat/Emas:', e); }

  const safePeriod = (currentFilter === 'range' ? (startDate + '_sd_' + endDate) : (currentFilter === 'all' ? 'SEMUA_DATA' : targetMonth)).replace(/[^0-9A-Za-z_-]/g, '_');
  const filename=`kas_pribadi_laporan_${safePeriod}.xlsx`;
  XLSX.writeFile(wb,filename,{bookType:'xlsx'});
  showToast(`Laporan XLS ${monthLabel} didownload`);
}

const KAS_REALTIME_DEBOUNCE_MS=350;
const KAS_FALLBACK_POLL_MS=15000;
const KAS_DIGITAL_SYNC_INTERVAL_MS=60000;
const KAS_MARKET_SYNC_INTERVAL_MS=5*60*1000;
const KAS_RESUME_MIN_GAP_MS=1500;
const KAS_CHANNEL_RECONNECT_HIDDEN_MS=20000;

let financeRealtimeRefreshTimer=0;
let kasRealtimeDebounceTimer=0;
let kasFallbackPollTimer=0;
let kasLifecycleListenersBound=false;
let kasRealtimeSyncing=false;
let kasInitCompleted=false;
let kasInitInFlight=false;
let activeKasSyncPromise=null;
let queuedKasSyncOpts=null;
let lastKnownTodayDate=getLocalDateString();
let lastBackgroundHiddenAt=0;
let lastResumeSyncAt=0;
let lastDigitalSyncAt=0;
let lastMarketSyncAt=0;
let lastRenderedCategorySig='';

const personalRealtimeChannels=new Map();
const personalRealtimeStatuses=new Map();
const personalRealtimeRetryTimers=new Map();
const personalRealtimeRetryCounts=new Map();
const serverPusatRealtimeChannels=new Map();
const serverPusatRealtimeStatuses=new Map();
const serverPusatRealtimeRetryTimers=new Map();
const serverPusatRealtimeRetryCounts=new Map();

function isKasAppUnlocked(){
  return Boolean(kasAppStarted&&!document.body.classList.contains('kas-locked'));
}
function isOwnerPayloadRelevant(payload){
  const n=payload&&payload.new&&typeof payload.new==='object'?payload.new:null;
  const o=payload&&payload.old&&typeof payload.old==='object'?payload.old:null;
  if(n&&n.owner_id&&String(n.owner_id)!==OWNER_ID)return false;
  if(o&&o.owner_id&&String(o.owner_id)!==OWNER_ID)return false;
  return true;
}
function updateKasRealtimeBadge(stateOverride=''){
  const badge=$('kasRealtimeBadge'),label=$('kasRealtimeLabel');
  if(!badge||!label)return;
  const online=typeof navigator==='undefined'||navigator.onLine!==false;
  const personalOk=personalRealtimeStatuses.get('transactions')==='SUBSCRIBED';
  const serverOk=!firebaseDb||serverPusatRealtimeStatuses.get('transactions')==='SUBSCRIBED';
  let mode=stateOverride;
  if(!mode){
    if(!online)mode='offline';
    else if(kasRealtimeSyncing||kasRefreshBusy)mode='syncing';
    else if(personalOk&&serverOk)mode='live';
    else mode='polling';
  }
  badge.classList.remove('is-live','is-syncing','is-polling','is-offline');
  if(mode==='offline'){
    badge.classList.add('is-offline');
    label.textContent='Offline';
  }else if(mode==='syncing'){
    badge.classList.add('is-syncing');
    label.textContent='Sync...';
  }else if(mode==='live'){
    badge.classList.add('is-live');
    label.textContent='Live';
  }else{
    badge.classList.add('is-polling');
    label.textContent='Auto Sync';
  }
}
function computeKasCategorySignature(){
  return (expenseCategories||[]).map(c=>`${c.id}:${c.name}:${c.sort_order}`).join('|');
}
function computeKasDataSignature(){
  const txSig=(transactions||[]).map(t=>`${t.id}:${t.date}:${t.type}:${t.amount}:${t.category_id||''}:${t.category_name||''}:${t.description||''}`).join('|');
  const obSig=(openingBalances||[]).map(r=>`${r.id}:${r.date}:${r.amount}:${r.description||''}`).join('|');
  const efSig=(emergencyFundHistory||[]).map(r=>`${r.id}:${r.date}:${r.kind}:${r.amount}:${r.target_type||''}`).join('|');
  const goldSig=(goldPurchases||[]).map(r=>`${r.id}:${r.date}:${r.entry_type}:${r.funding_source}:${r.gram}:${r.total_payment}`).join('|');
  const cdSig=(cashDrawerAudits||[]).map(r=>`${r.id}:${r.dateKey}:${r.status}:${r.baseAmount}:${r.actualAmount}:${r.adjustmentAmount}:${r.notifyStatus}:${r.note||''}`).join('|');
  const zakatSig=(zakatHistory||[]).map(r=>`${r.id}:${r.date}:${r.profitAtPayment}:${r.zakatPaid}:${r.cancelled?1:0}`).join('|');
  const salSig=(salaryTargets||[]).map(r=>`${r.month_key}:${r.target_amount||0}:${r.bonus_saved||0}`).join('|');
  const recSig=(receivables||[]).map(r=>`${r.id}:${r.name}:${r.amount}:${r.paid_amount}:${r.status}`).join('|');
  const catSig=computeKasCategorySignature();
  const adSig=autoDebitSettings?`${autoDebitSettings.enabled?1:0}:${autoDebitSettings.amount||0}:${autoDebitSettings.last_run_date||''}`:'';
  const fbTodaySig=(todayFirebaseIncomeRows||[]).map(r=>`${r.id||r._docId||''}:${r.dateKey}:${r.amount}`).join('|');
  const fbSelSig=currentPage==='firebase'?`${firebaseUploadDate}:${firebaseIncomeTotal}:${(firebaseIncomeRows||[]).length}`:'';
  const digSig=`${(serverPusatDigitalTxs||[]).length}:${(serverPusatDigitalTxs||[]).reduce((s,x)=>s+Number(x.amount||0),0)}:${(serverPusatDigitalTxs||[]).reduce((s,x)=>s+Number(x.profit||0),0)}`;
  return [
    getLocalDateString(),
    txSig,obSig,efSig,goldSig,cdSig,zakatSig,salSig,recSig,catSig,adSig,
    `${todayFirebaseIncomeTotal}:${window.__todayServerPusatBonusWd||0}:${fbTodaySig}`,
    digSig,
    fbSelSig
  ].join('##');
}
function renderAllKasViews(opts={}){
  const catSig=computeKasCategorySignature();
  const txModalOpen=Boolean($('transactionModal')&&!$('transactionModal').classList.contains('hidden'));
  const editMetaOpen=Boolean($('editExpenseMetaModal')&&!$('editExpenseMetaModal').classList.contains('hidden'));
  if(catSig!==lastRenderedCategorySig&&!txModalOpen&&!editMetaOpen){
    renderCategorySelects();
    lastRenderedCategorySig=catSig;
  }
  render();
  renderCashFisik();
  if(currentPage==='laporan'||opts.forceReport){
    const openAccordions=[];
    document.querySelectorAll('#reportCategoryList .category-accordion-detail').forEach(el=>{
      if(el.id&&!el.classList.contains('hidden'))openAccordions.push(el.id);
    });
    renderFinanceReport();
    openAccordions.forEach(id=>{
      const el=$(id);
      if(el)el.classList.remove('hidden');
    });
  }
  if($('opsModal')&&!$('opsModal').classList.contains('hidden'))renderOpsTodayList();
  if($('cashOutModal')&&!$('cashOutModal').classList.contains('hidden'))renderCashOutTodayList();
  if($('salaryFundModal')&&!$('salaryFundModal').classList.contains('hidden'))renderSalaryFundModal();
  if($('emergencyFundHistoryModal')&&!$('emergencyFundHistoryModal').classList.contains('hidden'))renderEmergencyFundHistoryModal();
  if($('goldHistoryModal')&&!$('goldHistoryModal').classList.contains('hidden'))renderGoldHistoryModal();
  if($('openingBalanceModal')&&!$('openingBalanceModal').classList.contains('hidden'))renderOpeningBalanceModal();
  if($('autoDebitModal')&&!$('autoDebitModal').classList.contains('hidden'))renderAutoDebitModalContent();
  if($('goldBuyModal')&&!$('goldBuyModal').classList.contains('hidden'))updateGoldBuyPreview();
  if($('goldSellModal')&&!$('goldSellModal').classList.contains('hidden'))updateGoldSellPreview();
  if($('zakatHistoryModal')&&!$('zakatHistoryModal').classList.contains('hidden')){
    const h=getZakatHistory(),box=$('zakatHistoryList');
    if(box)box.innerHTML=h.length?h.slice().reverse().map(r=>`<div class="item ${r.cancelled?'danger-card':''}"><div class="desc"><b>${r.date} ${r.cancelled?'(Batal)':''}</b><small>Dari laba ${formatRupiah(r.profitAtPayment)}</small></div><b class="num ${r.cancelled?'red':'gold'}">${formatRupiah(r.zakatPaid)}</b></div>`).join(''):'<div class="empty">Belum ada riwayat zakat</div>';
  }
  if($('categoryModal')&&!$('categoryModal').classList.contains('hidden')){
    if(document.activeElement!==$('categoryNameInput'))renderCategoryModal();
  }
}
async function handleKasDateRolloverIfNeeded(){
  const nowToday=getLocalDateString();
  if(!lastKnownTodayDate){lastKnownTodayDate=nowToday;return false;}
  if(nowToday===lastKnownTodayDate)return false;
  const oldToday=lastKnownTodayDate;
  lastKnownTodayDate=nowToday;
  ['inputDate','firebaseUploadDate','filterStartDate','filterEndDate','filterStartDateHistory','filterEndDateHistory','reportStartDate','reportEndDate'].forEach(id=>{
    const el=$(id);
    if(el&&el.value===oldToday)el.value=nowToday;
  });
  if(firebaseUploadDate===oldToday)firebaseUploadDate=nowToday;
  try{await runDailyAutoDebit();}catch(e){console.warn('Auto Debet rollover gagal:',e);}
  return true;
}
function mergeKasSyncOpts(a={},b={}){
  return {
    personal:Boolean(a.personal||b.personal),
    serverPusat:Boolean(a.serverPusat||b.serverPusat),
    digital:Boolean(a.digital||b.digital),
    selectedServerDate:Boolean(a.selectedServerDate||b.selectedServerDate),
    forceRender:Boolean(a.forceRender||b.forceRender),
    throwOnError:Boolean(a.throwOnError||b.throwOnError)
  };
}
async function executeKasSyncCycle(opts={}){
  if(!supabaseClient||!isKasAppUnlocked())return false;
  const dateRolledOver=await handleKasDateRolloverIfNeeded();
  const syncPersonal=Boolean(opts.personal||opts.serverPusat||dateRolledOver);
  const syncServer=Boolean(opts.serverPusat||dateRolledOver);
  const beforeSig=computeKasDataSignature();
  if(syncPersonal){
    await Promise.all([
      loadTransactions(),
      loadEmergencyFundHistory().catch(()=>{}),
      loadGoldPurchases().catch(()=>{}),
      loadOpeningBalances().catch(()=>{}),
      loadCashDrawerAudits().catch(()=>{}),
      loadExpenseCategories().catch(()=>{}),
      loadZakatHistory().catch(()=>{}),
      loadSalaryTargets().catch(()=>{}),
      loadReceivables().catch(()=>{}),
      loadAutoDebitSettings().catch(()=>{})
    ]);
    await migrateLegacyEmergencyAndGoldFromTransactions().catch(()=>{});
    await migrateLegacySaldoAwalFromTransactions().catch(()=>{});
  }
  if(syncServer&&firebaseDb){
    const today=getLocalDateString();
    const shouldRefreshDigital=Boolean(opts.digital||dateRolledOver||!lastDigitalSyncAt||(Date.now()-lastDigitalSyncAt>=KAS_DIGITAL_SYNC_INTERVAL_MS));
    if(shouldRefreshDigital){
      await loadServerPusatDigitalTxs().catch(()=>{});
      lastDigitalSyncAt=Date.now();
    }
    await refreshFirebaseRowsOnce(today,'today',{skipRender:true});
    if(!shouldRefreshDigital&&(todayFirebaseIncomeRows||[]).some(isDigitalServerTx)){
      await loadServerPusatDigitalTxs().catch(()=>{});
      lastDigitalSyncAt=Date.now();
    }
    if((opts.selectedServerDate||currentPage==='firebase')&&firebaseUploadDate&&firebaseUploadDate!==today){
      await refreshFirebaseRowsOnce(firebaseUploadDate,'selected',{skipRender:true});
    }else if(currentPage==='firebase'&&(!firebaseUploadDate||firebaseUploadDate===today)){
      firebaseIncomeRows=[...(todayFirebaseIncomeRows||[])];
      firebaseIncomeTotal=Number(todayFirebaseIncomeTotal||0);
    }
  }
  const afterSig=computeKasDataSignature();
  if(afterSig!==beforeSig||opts.forceRender){
    renderAllKasViews({forceReport:Boolean(opts.forceRender)});
    return true;
  }
  return false;
}
async function runKasSync(opts={}){
  if(!supabaseClient||!isKasAppUnlocked())return false;
  if(typeof navigator!=='undefined'&&navigator.onLine===false){
    updateKasRealtimeBadge('offline');
    return false;
  }
  if(activeKasSyncPromise){
    queuedKasSyncOpts=mergeKasSyncOpts(queuedKasSyncOpts||{},opts);
    return activeKasSyncPromise;
  }
  kasRealtimeSyncing=true;
  updateKasRealtimeBadge('syncing');
  activeKasSyncPromise=(async()=>{
    let currentOpts={...opts};
    let changed=false;
    try{
      while(true){
        try{
          const didChange=await executeKasSyncCycle(currentOpts);
          if(didChange)changed=true;
        }catch(e){
          console.warn('Sinkronisasi realtime kas gagal:',e);
          if(currentOpts.throwOnError)throw e;
        }
        if(!queuedKasSyncOpts)break;
        currentOpts=queuedKasSyncOpts;
        queuedKasSyncOpts=null;
      }
      return changed;
    }finally{
      kasRealtimeSyncing=false;
      activeKasSyncPromise=null;
      updateKasRealtimeBadge();
    }
  })();
  return activeKasSyncPromise;
}
function scheduleKasRealtimeSync(opts={},delayMs=KAS_REALTIME_DEBOUNCE_MS){
  if(!isKasAppUnlocked())return;
  queuedKasSyncOpts=mergeKasSyncOpts(queuedKasSyncOpts||{},opts);
  clearTimeout(kasRealtimeDebounceTimer);
  kasRealtimeDebounceTimer=setTimeout(()=>{
    const pending=queuedKasSyncOpts||{personal:true,serverPusat:true};
    queuedKasSyncOpts=null;
    runKasSync(pending);
  },Math.max(80,Number(delayMs||KAS_REALTIME_DEBOUNCE_MS)));
}
function scheduleFinanceRealtimeRefresh(){
  scheduleKasRealtimeSync({personal:true});
}
function clearChannelRetryTimer(map,key){
  const t=map.get(key);
  if(t){clearTimeout(t);map.delete(key);}
}
function subscribePersonalTableChannel(table,isCore=false){
  if(!supabaseClient||!supabaseClient.channel||!isKasAppUnlocked())return;
  clearChannelRetryTimer(personalRealtimeRetryTimers,table);
  const existing=personalRealtimeChannels.get(table);
  if(existing){
    const state=String(existing.state||'');
    if(state==='joined'||state==='joining')return;
    try{supabaseClient.removeChannel(existing).catch(()=>{});}catch(e){}
    personalRealtimeChannels.delete(table);
  }
  const ch=supabaseClient
    .channel(`kas-rt-${table}-${Date.now().toString(36)}`)
    .on('postgres_changes',{event:'*',schema:'public',table},payload=>{
      if(!isOwnerPayloadRelevant(payload))return;
      scheduleKasRealtimeSync({personal:true});
    })
    .subscribe(status=>{
      const prevStatus=personalRealtimeStatuses.get(table)||'';
      personalRealtimeStatuses.set(table,status);
      updateKasRealtimeBadge();
      if(status==='SUBSCRIBED'){
        personalRealtimeRetryCounts.set(table,0);
        if(prevStatus&&prevStatus!=='SUBSCRIBED'){
          scheduleKasRealtimeSync({personal:true},150);
        }
      }else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'||status==='CLOSED'){
        personalRealtimeChannels.delete(table);
        try{supabaseClient.removeChannel(ch).catch(()=>{});}catch(e){}
        const retries=(personalRealtimeRetryCounts.get(table)||0)+1;
        personalRealtimeRetryCounts.set(table,retries);
        if(!isCore&&retries>1)return;
        if(!document.hidden&&isKasAppUnlocked()&&navigator.onLine!==false){
          const wait=Math.min(30000,3000*Math.pow(2,Math.min(retries-1,3)));
          const timer=setTimeout(()=>{
            if(!document.hidden&&isKasAppUnlocked())subscribePersonalTableChannel(table,isCore);
          },wait);
          personalRealtimeRetryTimers.set(table,timer);
        }
      }
    });
  personalRealtimeChannels.set(table,ch);
}
function subscribeServerPusatTableChannel(table,isCore=false){
  if(!serverPusatClient||!serverPusatClient.channel||!isKasAppUnlocked())return;
  clearChannelRetryTimer(serverPusatRealtimeRetryTimers,table);
  const existing=serverPusatRealtimeChannels.get(table);
  if(existing){
    const state=String(existing.state||'');
    if(state==='joined'||state==='joining')return;
    try{serverPusatClient.removeChannel(existing).catch(()=>{});}catch(e){}
    serverPusatRealtimeChannels.delete(table);
  }
  const ch=serverPusatClient
    .channel(`kas-sp-rt-${table}-${Date.now().toString(36)}`)
    .on('postgres_changes',{event:'*',schema:'public',table},payload=>{
      const raw=(payload&&payload.new&&payload.new.data)||payload?.new||null;
      const needDigital=table==='ppob_transactions'||Boolean(raw&&isDigitalServerTx(raw));
      scheduleKasRealtimeSync({serverPusat:true,digital:needDigital,selectedServerDate:currentPage==='firebase'});
    })
    .subscribe(status=>{
      const prevStatus=serverPusatRealtimeStatuses.get(table)||'';
      serverPusatRealtimeStatuses.set(table,status);
      updateKasRealtimeBadge();
      if(status==='SUBSCRIBED'){
        serverPusatRealtimeRetryCounts.set(table,0);
        if(prevStatus&&prevStatus!=='SUBSCRIBED'){
          scheduleKasRealtimeSync({serverPusat:true,digital:table==='ppob_transactions',selectedServerDate:currentPage==='firebase'},150);
        }
      }else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'||status==='CLOSED'){
        serverPusatRealtimeChannels.delete(table);
        try{serverPusatClient.removeChannel(ch).catch(()=>{});}catch(e){}
        const retries=(serverPusatRealtimeRetryCounts.get(table)||0)+1;
        serverPusatRealtimeRetryCounts.set(table,retries);
        if(!isCore&&retries>1)return;
        if(!document.hidden&&isKasAppUnlocked()&&navigator.onLine!==false){
          const wait=Math.min(30000,3000*Math.pow(2,Math.min(retries-1,3)));
          const timer=setTimeout(()=>{
            if(!document.hidden&&isKasAppUnlocked())subscribeServerPusatTableChannel(table,isCore);
          },wait);
          serverPusatRealtimeRetryTimers.set(table,timer);
        }
      }
    });
  serverPusatRealtimeChannels.set(table,ch);
}
function teardownKasRealtime(){
  clearTimeout(financeRealtimeRefreshTimer);
  clearTimeout(kasRealtimeDebounceTimer);
  personalRealtimeRetryTimers.forEach(t=>clearTimeout(t));
  personalRealtimeRetryTimers.clear();
  serverPusatRealtimeRetryTimers.forEach(t=>clearTimeout(t));
  serverPusatRealtimeRetryTimers.clear();
  personalRealtimeChannels.forEach(ch=>{
    try{if(supabaseClient)supabaseClient.removeChannel(ch).catch(()=>{});}catch(e){}
  });
  personalRealtimeChannels.clear();
  personalRealtimeStatuses.clear();
  serverPusatRealtimeChannels.forEach(ch=>{
    try{if(serverPusatClient)serverPusatClient.removeChannel(ch).catch(()=>{});}catch(e){}
  });
  serverPusatRealtimeChannels.clear();
  serverPusatRealtimeStatuses.clear();
  updateKasRealtimeBadge('polling');
}
function ensureKasRealtimeChannels(forceReconnect=false){
  if(!isKasAppUnlocked())return;
  if(forceReconnect)teardownKasRealtime();
  const personalTables=[
    {table:'transactions',core:true},
    {table:'manual_incomes',core:false},
    {table:CASH_DRAWER_TABLE,core:false},
    {table:EMERGENCY_FUND_TABLE,core:false},
    {table:GOLD_PURCHASES_TABLE,core:false},
    {table:OPENING_BALANCE_TABLE,core:false},
    {table:'receivables',core:false},
    {table:'zakat_history',core:false},
    {table:'salary_targets',core:false},
    {table:'expense_categories',core:false},
    {table:'auto_debit_settings',core:false}
  ];
  personalTables.forEach(({table,core})=>subscribePersonalTableChannel(table,core));
  if(serverPusatClient){
    const spTables=[
      {table:'transactions',core:true},
      {table:'ppob_transactions',core:false},
      {table:'manualBonuses',core:false},
      {table:'closings',core:false}
    ];
    spTables.forEach(({table,core})=>subscribeServerPusatTableChannel(table,core));
  }
}
function triggerResumeKasSync(opts={}){
  if(!isKasAppUnlocked())return;
  if(typeof navigator!=='undefined'&&navigator.onLine===false){
    updateKasRealtimeBadge('offline');
    return;
  }
  const now=Date.now();
  if(!opts.force&&(now-lastResumeSyncAt)<KAS_RESUME_MIN_GAP_MS)return;
  lastResumeSyncAt=now;
  if(!kasInitCompleted){
    if(!kasInitInFlight)initApp();
    return;
  }
  const hiddenDuration=lastBackgroundHiddenAt?(now-lastBackgroundHiddenAt):0;
  const forceReconnect=Boolean(opts.forceReconnect||hiddenDuration>=KAS_CHANNEL_RECONNECT_HIDDEN_MS);
  lastBackgroundHiddenAt=0;
  personalRealtimeRetryCounts.clear();
  serverPusatRealtimeRetryCounts.clear();
  ensureKasRealtimeChannels(forceReconnect);
  runKasSync({
    personal:true,
    serverPusat:true,
    digital:true,
    selectedServerDate:currentPage==='firebase'
  });
  if(now-lastMarketSyncAt>=KAS_MARKET_SYNC_INTERVAL_MS){
    lastMarketSyncAt=now;
    refreshGoldPrice(false).catch(()=>{});
    refreshStockWatchlist(false).catch(()=>{});
  }
}
function startKasFallbackPoll(){
  if(kasFallbackPollTimer)clearInterval(kasFallbackPollTimer);
  kasFallbackPollTimer=setInterval(()=>{
    if(document.hidden||!isKasAppUnlocked())return;
    if(typeof navigator!=='undefined'&&navigator.onLine===false){
      updateKasRealtimeBadge('offline');
      return;
    }
    if(!kasInitCompleted){
      if(!kasInitInFlight)initApp();
      return;
    }
    ensureKasRealtimeChannels(false);
    runKasSync({
      personal:true,
      serverPusat:true,
      selectedServerDate:currentPage==='firebase'
    });
    if(Date.now()-lastMarketSyncAt>=KAS_MARKET_SYNC_INTERVAL_MS){
      lastMarketSyncAt=Date.now();
      refreshGoldPrice(false).catch(()=>{});
      refreshStockWatchlist(false).catch(()=>{});
    }
  },KAS_FALLBACK_POLL_MS);
}
function stopKasFallbackPoll(){
  if(kasFallbackPollTimer){
    clearInterval(kasFallbackPollTimer);
    kasFallbackPollTimer=0;
  }
}
function bindKasLifecycleSync(){
  if(kasLifecycleListenersBound)return;
  kasLifecycleListenersBound=true;
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){
      lastBackgroundHiddenAt=Date.now();
    }else{
      triggerResumeKasSync();
    }
  });
  window.addEventListener('focus',()=>{
    if(!document.hidden)triggerResumeKasSync();
  });
  window.addEventListener('pageshow',e=>{
    if(e&&e.persisted)triggerResumeKasSync({forceReconnect:true});
    else if(!document.hidden)triggerResumeKasSync();
  });
  window.addEventListener('online',()=>{
    updateKasRealtimeBadge('syncing');
    triggerResumeKasSync({force:true,forceReconnect:true});
  });
  window.addEventListener('offline',()=>{
    updateKasRealtimeBadge('offline');
  });
}
function ensureKasRealtimeStarted(){
  lastKnownTodayDate=getLocalDateString();
  bindKasLifecycleSync();
  if(kasInitCompleted)ensureKasRealtimeChannels(false);
  startKasFallbackPoll();
  updateKasRealtimeBadge();
}

/* ===== Fitur Ganti Font Aplikasi ===== */
const FONT_MODES = [
  { key: 'custom',   label: 'Aa Kids',    toastName: 'Kids Word' },
  { key: 'opensans', label: 'Aa OpenSans',toastName: 'Open Sans' },
  { key: 'misans',   label: 'Aa MiSans',  toastName: 'MI Sans' },
  { key: 'system',   label: 'Aa HP',      toastName: 'Font HP' }
];
function applyFontMode(){
  const mode = localStorage.getItem('appFontMode') || 'custom';
  document.body.classList.remove('font-mode-system','font-mode-opensans','font-mode-misans');
  if(mode === 'system') document.body.classList.add('font-mode-system');
  if(mode === 'opensans') document.body.classList.add('font-mode-opensans');
  if(mode === 'misans') document.body.classList.add('font-mode-misans');
  const btn = document.getElementById('fontSwitchBtn');
  const found = FONT_MODES.find(m => m.key === mode) || FONT_MODES[0];
  if(btn) btn.textContent = found.label;
}
function toggleAppFont(){
  const current = localStorage.getItem('appFontMode') || 'custom';
  const idx = FONT_MODES.findIndex(m => m.key === current);
  const next = FONT_MODES[(idx + 1) % FONT_MODES.length];
  localStorage.setItem('appFontMode', next.key);
  applyFontMode();
  showToast('Font diganti ke ' + next.toastName);
}
applyFontMode();


/* ===== PIN LOGIN GATE =====
   Aplikasi dikunci di layar PIN saat pertama kali dibuka di perangkat ini.
   PIN diverifikasi server lewat Edge Function clever-responder
   (ROCKY_KAS_VERIFY_PIN_URL); PIN mentah tidak disimpan di mana pun.
   Token sesi disimpan di localStorage supaya cukup login 1x di awal,
   sementara aksi hapus / restore tetap meminta PIN via openPasswordModal. */
let kasAppStarted=false,kasPinLoginBusy=false,kasPinFailCount=0,kasPinLockUntil=0;
function decodeKasTokenPayload(token){
  try{
    const parts=String(token||'').trim().split('.');
    const b64Part=parts.length===2?parts[0]:(parts.length===3?parts[1]:'');
    if(!b64Part)return null;
    const norm=b64Part.replace(/-/g,'+').replace(/_/g,'/');
    const pad='='.repeat((4-(norm.length%4))%4);
    return JSON.parse(atob(norm+pad));
  }catch(e){
    return null;
  }
}
function kasTokenLooksValid(){
  if(!kasSessionToken)kasSessionToken=readSavedKasSessionToken();
  if(!kasSessionToken)return false;
  const payload=decodeKasTokenPayload(kasSessionToken);
  if(!payload||!payload.pv){
    persistKasSessionToken('');
    return false;
  }
  if(payload.exp&&Number(payload.exp)*1000<=Date.now()){
    persistKasSessionToken('');
    return false;
  }
  return true;
}
async function verifyKasSessionInBackground(){
  if(!kasSessionToken||!ROCKY_KAS_CHECK_SESSION_URL)return;
  if(typeof navigator!=='undefined'&&navigator.onLine===false)return;
  try{
    const res=await fetch(ROCKY_KAS_CHECK_SESSION_URL,{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+kasSessionToken},
      body:JSON.stringify({sessionToken:kasSessionToken})
    });
    if(res.status===401){
      persistKasSessionToken('');
      showKasPinLock('Sesi berakhir atau PIN berubah di Supabase. Masukkan PIN kembali.');
    }
  }catch(e){}
}
function showKasPinLock(message){
  stopKasFallbackPoll();
  teardownKasRealtime();
  document.body.classList.add('kas-locked');
  const err=$('kasPinError');
  if(err){
    if(message){err.textContent=message;err.style.display='block';}
    else{err.textContent='';err.style.display='none';}
  }
  const input=$('kasPinInput');
  if(input){input.value='';setTimeout(()=>input.focus(),80);}
}
function hideKasPinLock(){
  document.body.classList.remove('kas-locked');
  const err=$('kasPinError');
  if(err){err.textContent='';err.style.display='none';}
  const input=$('kasPinInput');
  if(input)input.value='';
}
function lockKasApp(){
  persistKasSessionToken('');
  showKasPinLock('');
}
async function submitKasPinLogin(){
  if(kasPinLoginBusy)return;
  const now=Date.now();
  if(now<kasPinLockUntil){
    showKasPinLock('Terlalu banyak PIN salah. Coba lagi dalam '+Math.ceil((kasPinLockUntil-now)/1000)+' detik.');
    return;
  }
  const input=$('kasPinInput'),btn=$('kasPinBtn');
  const pin=String(input?input.value:'').replace(/\D/g,'').trim();
  if(!pin){showKasPinLock('Masukkan PIN terlebih dahulu.');return;}
  kasPinLoginBusy=true;
  if(btn){btn.disabled=true;btn.textContent='Memeriksa...';}
  try{
    const res=await fetch(ROCKY_KAS_VERIFY_PIN_URL,{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({pin})
    });
    const data=await res.json().catch(()=>null);
    if(res.ok&&data&&data.ok&&data.sessionToken){
      persistKasSessionToken(data.sessionToken);
      kasPinFailCount=0;kasPinLockUntil=0;
      hideKasPinLock();
      if(!kasAppStarted||!kasInitCompleted){kasAppStarted=true;initApp();}
      else{ensureKasRealtimeStarted();triggerResumeKasSync({force:true,forceReconnect:true});}
    }else{
      kasPinFailCount++;
      if(kasPinFailCount>=3){
        const waitSec=Math.min(60,5*Math.pow(2,kasPinFailCount-3));
        kasPinLockUntil=Date.now()+waitSec*1000;
        showKasPinLock('PIN salah. Tunggu '+waitSec+' detik sebelum mencoba lagi.');
      }else{
        showKasPinLock((data&&data.error)||'PIN salah. Silakan coba lagi.');
      }
    }
  }catch(err){
    showKasPinLock('Gagal verifikasi PIN ke server. Periksa koneksi internet, lalu coba lagi.');
  }finally{
    kasPinLoginBusy=false;
    if(btn){btn.disabled=false;btn.textContent='Buka Aplikasi';}
  }
}
function startKasPinGate(){
  const input=$('kasPinInput');
  if(input){
    input.addEventListener('input',()=>{input.value=input.value.replace(/\D/g,'');});
    input.addEventListener('keydown',(e)=>{if(e.key==='Enter')submitKasPinLogin();});
  }
  if(kasTokenLooksValid()){
    hideKasPinLock();
    kasAppStarted=true;
    initApp();
    verifyKasSessionInBackground();
  }else{
    showKasPinLock('');
  }
}

async function initApp(){
  if(kasInitInFlight)return;
  kasInitInFlight=true;
  try{
    if(!supabaseClient&&!initSupabase())return;
    // Tampilkan loading saat fetch Supabase
    const nb=$('netBalance');if(nb){nb.innerText='Memuat...';nb.style.opacity='0.5';}
    const st=$('statusText'),sb=$('statusBadge');
    if(st)st.innerText='Koneksi...';
    if(sb){sb.style.background='#e0f2fe';sb.style.color='#0369a1';}
    updateKasRealtimeBadge('syncing');
    if(!firebaseDb)initFirebase();
    await ensureKasArchiveLoaded(false).catch(()=>{});
    updateSamsungKasArchiveCard();
    // Tunggu Supabase + Server Pusat keduanya siap sebelum render pertama
    const SERVER_TIMEOUT=4000; // max tunggu 4 detik
    await loadTransactions();
    try{await loadEmergencyFundHistory();}catch(e){console.warn('Tabel emergency_fund_entries belum siap:',e)}
    try{await loadGoldPurchases();}catch(e){console.warn('Tabel gold_purchases belum siap:',e)}
    try{await loadOpeningBalances();}catch(e){console.warn('Tabel opening_balances belum siap:',e)}
    try{await loadCashDrawerAudits();}catch(e){console.warn('Tabel audit cash fisik belum siap:',e)}
    restoreGoldPriceCache();
    restoreDigitalTxsCache();
    restoreStockWatchlistState();
    try{await loadExpenseCategories();await ensureDefaultExpenseCategories();await migrateLegacyExpenseCategories();}catch(e){console.warn('Kategori belum siap:',e)}
    await migrateLegacyEmergencyAndGoldFromTransactions();
    await migrateLegacySaldoAwalFromTransactions();
    try{await loadSalaryTargets();}catch(e){console.warn('Salary targets gagal diload',e)}
    await loadZakatHistory();
    await loadReceivables();
    if(firebaseDb){
      // Tunggu snapshot pertama Server Pusat hari ini + rincian PPOB agar laba est akurat.
      await Promise.race([
        Promise.all([startTodayFirebaseWatch(),loadServerPusatDigitalTxs()]),
        new Promise(r=>setTimeout(r,SERVER_TIMEOUT))
      ]);
      lastDigitalSyncAt=Date.now();
      if(currentPage==='firebase')startFirebaseWatch(firebaseUploadDate||getLocalDateString());
      else{
        firebaseIncomeRows=[...(todayFirebaseIncomeRows||[])];
        firebaseIncomeTotal=Number(todayFirebaseIncomeTotal||0);
      }
    }
    try{await runDailyAutoDebit();await loadTransactions();}catch(e){console.warn('Auto Debet Harian gagal jalan:',e)}
    // Semua data siap — render sekali, langsung akurat
    if(nb)nb.style.opacity='1';
    if(st)st.innerText='Aman';
    if(sb){sb.style.background='';sb.style.color='';}
    kasInitCompleted=true;
    lastRenderedCategorySig=computeKasCategorySignature();
    renderAllKasViews({forceReport:currentPage==='laporan'});
    renderGoldSection();renderStockWatchSection();
    refreshGoldPrice(false);
    refreshStockWatchlist(false);
    lastMarketSyncAt=Date.now();
    // Supabase Realtime (Personal Kas + Server Pusat) + Auto-Resume + Polling Cadangan
    try{
      ensureKasRealtimeStarted();
    }catch(e){console.warn('Realtime tidak aktif:',e);}
    showToast('Supabase tersambung');
  }catch(e){
    console.error(e);
    updateKasRealtimeBadge('polling');
    try{ensureKasRealtimeStarted();}catch(_){}
    showToast('Gagal konek: '+e.message,6000);
  }finally{
    kasInitInFlight=false;
  }
}startKasPinGate();

// ============================================================
// GLOBAL MODAL KEYBOARD FIX (addition, tidak mengubah logic lama)
// Tujuan: semua popup/modal (bukan cuma transactionModal) ikut
// menyesuaikan posisi & tinggi saat keyboard Android muncul,
// supaya input yang sedang difokus tidak ketutup keyboard.
// ============================================================
let globalKeyboardFixReady=false,globalKeyboardTimer=null;
// State anti-goyang: nyimpen nilai terakhir yang benar-benar dipakai supaya
// getaran kecil (mis. bar prediksi angka Gboard naik-turun beberapa px saat
// mengetik) tidak memicu reposisi + scroll ulang tiap event.
let globalKbLastModal=null,globalKbLastVisibleH=null,globalKbLastOffsetTop=null,globalKbLifted=false,globalKbScrolledEl=null;
function getOpenModalEl(){
  const modals=document.querySelectorAll('.modal');
  for(const m of modals){ if(!m.classList.contains('hidden')) return m; }
  return null;
}
function resetGlobalKeyboardState(){
  globalKbLastModal=null;globalKbLastVisibleH=null;globalKbLastOffsetTop=null;
  globalKbLifted=false;globalKbScrolledEl=null;
}
function adjustAnyModalForKeyboard(){
  const modal=getOpenModalEl();
  if(!modal){ resetGlobalKeyboardState(); return; }
  // Modal transactionModal sudah punya handler khusus sendiri.
  if(modal.id==='transactionModal') return;
  if(modal!==globalKbLastModal) resetGlobalKeyboardState();
  const vv=window.visualViewport;
  const layoutH=window.innerHeight||document.documentElement.clientHeight||screen.height||0;
  const visibleH=Math.max(280,Math.floor(vv&&vv.height?vv.height:layoutH));
  const offsetTop=Math.max(0,Math.floor(vv&&typeof vv.offsetTop==='number'?vv.offsetTop:0));
  const hiddenByKeyboard=Math.max(0,Math.floor(layoutH-visibleH-offsetTop));
  const activeInModal=modal.contains(document.activeElement);
  const mustLift=activeInModal&&hiddenByKeyboard>70;
  // Toleransi getaran: kalau statusnya sama (masih terangkat/masih normal)
  // dan perubahan tinggi/posisi kecil (<24px), abaikan — ini cuma noise
  // dari keyboard, bukan perubahan beneran, jadi jangan reposisi lagi.
  const SHAKE_TOLERANCE=24;
  if(mustLift===globalKbLifted&&globalKbLastVisibleH!=null){
    const dH=Math.abs(visibleH-globalKbLastVisibleH);
    const dO=Math.abs(offsetTop-globalKbLastOffsetTop);
    if(dH<SHAKE_TOLERANCE&&dO<SHAKE_TOLERANCE) return;
  }
  globalKbLastModal=modal;globalKbLastVisibleH=visibleH;globalKbLastOffsetTop=offsetTop;globalKbLifted=mustLift;
  if(mustLift){
    modal.style.height=visibleH+'px';
    modal.style.top=offsetTop+'px';
    modal.style.bottom='auto';
    modal.style.alignItems='flex-start';
    const box=modal.querySelector('.box');
    // Sisakan jarak di atas & bawah (bukan cuma atas) supaya box tidak
    // mepet ke tepi container — kalau mepet, sudut rounded di bawah
    // kelihatan lancip/kepotong walau border-radius CSS-nya tetap ada.
    if(box){ box.style.maxHeight=(visibleH-32)+'px'; box.style.marginTop='8px'; box.style.marginBottom='8px'; }
    const active=document.activeElement;
    // Scroll ke posisi input cuma sekali per fokus (bukan tiap event resize),
    // supaya tidak ada "loncatan" berulang saat user sedang mengetik.
    if(active&&modal.contains(active)&&globalKbScrolledEl!==active){
      globalKbScrolledEl=active;
      setTimeout(()=>{try{active.scrollIntoView({block:'center',inline:'nearest'});}catch(e){}},60);
    }
  }else{
    globalKbScrolledEl=null;
    modal.style.removeProperty('height');
    modal.style.removeProperty('top');
    modal.style.removeProperty('bottom');
    modal.style.removeProperty('align-items');
    const box=modal.querySelector('.box');
    if(box){ box.style.removeProperty('max-height'); box.style.removeProperty('margin-top'); box.style.removeProperty('margin-bottom'); }
  }
}
function bindGlobalKeyboardFix(){
  if(globalKeyboardFixReady) return;
  globalKeyboardFixReady=true;
  const schedule=()=>{
    if(globalKeyboardTimer) clearTimeout(globalKeyboardTimer);
    if(window.requestAnimationFrame) requestAnimationFrame(adjustAnyModalForKeyboard);
    globalKeyboardTimer=setTimeout(adjustAnyModalForKeyboard,60);
  };
  try{window.addEventListener('resize',schedule,{passive:true});}catch(e){window.addEventListener('resize',schedule);}
  try{window.addEventListener('orientationchange',schedule,{passive:true});}catch(e){window.addEventListener('orientationchange',schedule);}
  if(window.visualViewport){
    try{window.visualViewport.addEventListener('resize',schedule,{passive:true});}catch(e){window.visualViewport.addEventListener('resize',schedule);}
    try{window.visualViewport.addEventListener('scroll',schedule,{passive:true});}catch(e){window.visualViewport.addEventListener('scroll',schedule);}
  }
  document.addEventListener('focusin',e=>{ if(e.target.closest&&e.target.closest('.modal')) schedule(); },true);
  document.addEventListener('focusout',e=>{ if(e.target.closest&&e.target.closest('.modal')) setTimeout(adjustAnyModalForKeyboard,180); },true);
}
bindGlobalKeyboardFix();

// === PIUTANG LOGIC ===
function renderPiutangPage() {
  const unpaid = receivables.filter(r => r.status !== 'paid');
  const total = unpaid.reduce((s, r) => s + (Number(r.amount) - Number(r.paid_amount)), 0);
  if ($('piutangTotalAmount')) $('piutangTotalAmount').innerText = formatRupiah(total);
  if ($('piutangListCount')) $('piutangListCount').innerText = `${unpaid.length} data aktif`;
  const list = $('piutangList');
  if (!list) return;
  if (!receivables.length) {
    list.innerHTML = '<div class="empty">Belum ada data piutang tersimpan</div>';
    return;
  }
  list.innerHTML = receivables.map(r => {
    const isPaid = r.status === 'paid';
    const sisa = Number(r.amount) - Number(r.paid_amount);
    const pct = Math.min(100, Math.round((Number(r.paid_amount) / Number(r.amount)) * 100)) || 0;
    return `
      <div class="card" style="margin-bottom:8px; opacity:${isPaid ? 0.6 : 1}">
        <div style="display:flex; justify-content:space-between; align-items:flex-start">
          <div>
            <b style="font-size:15px; color:var(--ink); text-transform:capitalize">${escapeHtml(r.name)}</b>
            ${r.description ? `<div class="small" style="margin-top:2px; font-weight:700">${escapeHtml(r.description)}</div>` : ''}
          </div>
          <div style="text-align:right">
            <div style="font-size:10px; color:var(--ink2); font-weight:800; text-transform:uppercase">Total Pinjaman</div>
            <b class="num" style="font-size:15px; color:#e11d48">${formatRupiah(r.amount)}</b>
          </div>
        </div>
        <div style="margin-top:12px; background:#f1f5f9; border-radius:4px; padding:8px 10px">
          <div style="display:flex; justify-content:space-between; margin-bottom:4px; font-size:11px; font-weight:800">
            <span style="color:var(--green)">Terbayar: ${formatRupiah(r.paid_amount)}</span>
            <span style="color:#e11d48">Sisa: ${formatRupiah(sisa)}</span>
          </div>
          <div class="progressbar" style="height:6px; background:#cbd5e1"><span style="width:${pct}%; background:var(--green)"></span></div>
        </div>
        ${!isPaid ? `
        <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:10px">
          <button class="btn secondary" style="font-size:12px; padding:6px 12px" onclick="deletePiutang(${r.id})">Hapus</button>
          <button class="btn" style="background:var(--green); font-size:12px; padding:6px 12px" onclick="openPiutangPaymentModal(${r.id})">Catat Bayar</button>
        </div>` : ''}
        ${isPaid ? `<div class="small" style="margin-top:8px; text-align:right; color:var(--green); font-weight:800">LUNAS ✅</div>` : ''}
      </div>
    `;
  }).join('');
}

function openPiutangModal() {
  $('piutangName').value = '';
  $('piutangDesc').value = '';
  $('piutangAmount').value = '';
  $('piutangAmountPreview').innerText = '';
  $('piutangModal').classList.remove('hidden');
}
function closePiutangModal() { $('piutangModal').classList.add('hidden'); }
function handlePiutangPreview(input) {
  const val = Number(input.value) || 0;
  $('piutangAmountPreview').innerText = val > 0 ? formatRupiah(val) : '';
}
async function savePiutang() {
  const name = $('piutangName').value.trim();
  const desc = $('piutangDesc').value.trim();
  const amount = Number($('piutangAmount').value) || 0;
  if (!name || amount <= 0) { showToast('Nama dan nominal wajib diisi'); return; }
  
  const payload = { owner_id: OWNER_ID, name, description: desc, amount, paid_amount: 0, status: 'unpaid', is_auto: false };
  const { data, error } = await supabaseClient.from('receivables').insert(payload).select('id').single();
  if (error) { showToast('Gagal simpan piutang'); return; }
  
  // Create expense transaction
  const txDesc = `[PIUTANG] ${name}${desc ? ' - ' + desc : ''}`;
  const cat = getCategoryByName('Piutang') || getCategoryByName('Lainnya') || expenseCategories[0];
  const txPayload = { id: Date.now(), owner_id: OWNER_ID, date: getLocalDateString(), description: txDesc, amount, type: 'expense', category_id: cat ? Number(cat.id) : 0, category_name: cat ? cat.name : 'Piutang' };
  await saveTransaction(txPayload);
  
  showToast('Piutang dicatat & saldo berkurang');
  closePiutangModal();
  await Promise.all([loadReceivables(), loadTransactions()]);
  render();
  renderPiutangPage();
}
async function deletePiutang(id) {
  const r = receivables.find(x => x.id === id);
  if (!r) return;
  if (!confirm(`Hapus data piutang ${r.name}? Seluruh riwayat transaksi (pinjam & lunas) untuk piutang ini juga akan ikut dihapus agar Saldo Bersih kembali normal.`)) return;
  
  const { error } = await supabaseClient.from('receivables').delete().eq('owner_id', OWNER_ID).eq('id', id);
  if (error) { showToast('Gagal hapus piutang'); return; }

  const txName = r.name;
  const toDelete = transactions.filter(t => {
    const desc = String(t.description || '');
    if (desc === `[PIUTANG] ${txName}` || desc.startsWith(`[PIUTANG] ${txName} - `)) return true;
    if (desc === `[PELUNASAN PIUTANG] ${txName}`) return true;
    return false;
  });

  if (toDelete.length > 0) {
    const ids = toDelete.map(t => t.id);
    await supabaseClient.from('transactions').delete().eq('owner_id', OWNER_ID).in('id', ids);
  }

  showToast('Piutang dihapus');
  await Promise.all([loadReceivables(), loadTransactions()]);
  render();
  renderPiutangPage();
}

let activePaymentPiutang = null;
function openPiutangPaymentModal(id) {
  const r = receivables.find(x => x.id === id);
  if (!r) return;
  activePaymentPiutang = r;
  const sisa = Number(r.amount) - Number(r.paid_amount);
  $('piutangPaymentId').value = id;
  $('piutangPaymentName').innerText = r.name;
  $('piutangPaymentRemain').innerText = formatRupiah(sisa);
  $('piutangPaymentAmount').value = '';
  $('piutangPaymentPreview').innerText = '';
  $('piutangPaymentModal').classList.remove('hidden');
}
function closePiutangPaymentModal() { $('piutangPaymentModal').classList.add('hidden'); activePaymentPiutang = null; }
function handlePiutangPaymentPreview(input) {
  const val = Number(input.value) || 0;
  $('piutangPaymentPreview').innerText = val > 0 ? formatRupiah(val) : '';
}
async function savePiutangPayment() {
  if (!activePaymentPiutang) return;
  const pay = Number($('piutangPaymentAmount').value) || 0;
  if (pay <= 0) { showToast('Nominal tidak valid'); return; }
  const sisa = Number(activePaymentPiutang.amount) - Number(activePaymentPiutang.paid_amount);
  if (pay > sisa) { showToast('Pembayaran melebihi sisa hutang'); return; }
  
  const newPaid = Number(activePaymentPiutang.paid_amount) + pay;
  const status = newPaid >= Number(activePaymentPiutang.amount) ? 'paid' : 'partial';
  
  const { error } = await supabaseClient.from('receivables').update({ paid_amount: newPaid, status }).eq('owner_id', OWNER_ID).eq('id', activePaymentPiutang.id);
  if (error) { showToast('Gagal catat pembayaran'); return; }
  
  // Create income transaction
  const txDesc = `[PELUNASAN PIUTANG] ${activePaymentPiutang.name}`;
  const txPayload = { id: Date.now(), owner_id: OWNER_ID, date: getLocalDateString(), description: txDesc, amount: pay, type: 'income', category_id: 0, category_name: 'Pemasukan' };
  await saveTransaction(txPayload);
  
  showToast('Pembayaran dicatat & saldo bertambah');
  closePiutangPaymentModal();
  await Promise.all([loadReceivables(), loadTransactions()]);
  render();
  renderPiutangPage();
}
