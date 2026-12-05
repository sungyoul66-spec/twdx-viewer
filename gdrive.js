'use strict';
// Google Drive에서 바로 열기 (Google Picker + Google Identity Services)
// 권한: drive.file — 목사님이 Picker에서 고른 파일만 읽음. 파일 내용은 이 기기에서만 엽니다.
// 아래 세 값은 웹 앱용 공개 식별자입니다(비밀 아님). 비밀키(client secret)는 쓰지 않습니다.
const GD = {
  clientId: '1049560151974-lpr3r5qkkonfsvluu1gng9qeb05jab98.apps.googleusercontent.com',
  apiKey: 'AIzaSyAZCDLheTTB82E1akG8vea5NhLWP8_atwU',
  appId: '1049560151974',          // Google Cloud 프로젝트 번호
  scope: 'https://www.googleapis.com/auth/drive.file'
};
let gdToken = null, gdExp = 0, gdClient = null, gdPickerReady = false, gdBusy = false;

function gdConfigured(){ return !/^__/.test(GD.clientId) && !/^__/.test(GD.apiKey) && !/^__/.test(GD.appId); }
function gdLoad(src){
  return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.async = true; s.onload = ok; s.onerror = () => no(new Error('load ' + src)); document.head.appendChild(s); });
}
// 화면이 열릴 때 미리 불러 둠 — 버튼을 누른 순간 바로 로그인 창을 띄워야 iPad Safari가 창을 막지 않습니다.
async function gdPreload(){
  if (!gdConfigured() || !navigator.onLine || gdClient) return;
  try {
    await Promise.all([gdLoad('https://accounts.google.com/gsi/client'), gdLoad('https://apis.google.com/js/api.js')]);
    await new Promise(r => gapi.load('picker', { callback: r }));
    gdPickerReady = true;
    gdClient = google.accounts.oauth2.initTokenClient({
      client_id: GD.clientId, scope: GD.scope, callback: () => {},
      error_callback: err => {
        gdBusy = false;
        const t = err && err.type;
        if (t === 'popup_failed_to_open') toast('로그인 창이 막혔습니다. Safari 설정에서 \'팝업 차단\'을 끄거나, 버튼을 한 번 더 눌러 주세요.', 8000);
        else if (t === 'popup_closed') toast('로그인 창을 닫았습니다. 다시 하려면 \'Google Drive에서 열기\'를 누르세요.', 5000);
        else toast('Google 로그인에 실패했습니다: ' + (t || '알 수 없음'), 8000);
      }
    });
  } catch (e) { console.warn('Google 스크립트를 불러오지 못함', e); gdClient = null; }
}
function gdOpenClick(){
  if (!gdConfigured()) { toast('Google Drive 연결 설정이 아직 끝나지 않았습니다.', 6000); return; }
  if (!navigator.onLine) { toast('Google Drive에서 열려면 인터넷 연결이 필요합니다. (이미 열어 둔 파일은 인터넷 없이 계속 볼 수 있습니다)', 7000); return; }
  if (!gdClient || !gdPickerReady) { toast('Google 연결을 준비 중입니다. 잠시 뒤 다시 눌러 주세요.', 5000); gdPreload(); return; }
  if (gdBusy) return;
  if (gdToken && Date.now() < gdExp - 60000) { gdShowPicker(); return; }
  gdBusy = true;
  gdClient.callback = resp => {
    gdBusy = false;
    if (resp.error) { toast('Google 권한을 받지 못했습니다: ' + resp.error, 8000); return; }
    gdToken = resp.access_token; gdExp = Date.now() + (Number(resp.expires_in) || 3600) * 1000;
    gdShowPicker();
  };
  gdClient.requestAccessToken({ prompt: gdToken ? '' : 'consent' });
}
function gdShowPicker(){
  const P = google.picker;
  const tw = new P.DocsView(P.ViewId.DOCS).setMode(P.DocsViewMode.LIST).setQuery('.twdx').setIncludeFolders(false);
  tw.setLabel && tw.setLabel('씽크와이즈(.twdx)');
  const all = new P.DocsView(P.ViewId.DOCS).setMode(P.DocsViewMode.LIST).setIncludeFolders(true).setSelectFolderEnabled(false);
  all.setLabel && all.setLabel('모든 파일');
  new P.PickerBuilder()
    .addView(tw).addView(all)
    .setOAuthToken(gdToken).setDeveloperKey(GD.apiKey).setAppId(GD.appId)
    .setLocale('ko').setTitle('씽크와이즈 파일 고르기')
    .setCallback(gdPicked).build().setVisible(true);
}
async function gdPicked(data){
  const P = google.picker, act = data[P.Response.ACTION];
  if (act === P.Action.CANCEL) { toast('취소했습니다.', 2000); return; }
  if (act !== P.Action.PICKED) return;
  const d = data[P.Response.DOCUMENTS][0], id = d[P.Document.ID], name = d[P.Document.NAME] || 'map.twdx';
  if (!/\.twdx$/i.test(name)) { toast('\'' + name + '\'은(는) 씽크와이즈 .twdx 파일이 아닙니다. .twdx 파일을 골라 주세요.', 8000); return; }
  try {
    toast('Google Drive에서 받는 중…', 30000);
    const r = await fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?alt=media&supportsAllDrives=true', { headers: { Authorization: 'Bearer ' + gdToken } });
    if (r.status === 401) { gdToken = null; gdExp = 0; toast('Google 로그인이 만료되었습니다. \'Google Drive에서 열기\'를 다시 눌러 주세요.', 8000); return; }
    if (!r.ok) throw new Error('Google Drive 응답 ' + r.status);
    const blob = await r.blob();
    await openFile(new File([blob], name));
  } catch (e) { console.error(e); toast('Google Drive에서 받지 못했습니다: ' + e.message, 8000); }
}
document.getElementById('gdrive').addEventListener('click', gdOpenClick);
window.addEventListener('online', gdPreload);
gdPreload();
