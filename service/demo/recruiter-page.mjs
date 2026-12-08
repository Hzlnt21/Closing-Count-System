import {randomUUID} from 'node:crypto';

const strings = {
  id: {
    title:'Closing Count Demo', intro:'Coba alur tutup hari dengan outlet dan data latihan sendiri.',
    download:'Unduh APK Android', browser:'Buka simulasi browser', start:'Buat sesi latihan',
    before:'Sesi berlaku 8 jam. Setiap sesi dimulai dengan dua menu dan tiga bahan contoh.',
    after:'Salin kredensial sebelum menutup halaman ini. Keempat akun membuka outlet latihan yang sama.',
    flow:[
      'Masuk sebagai Rani atau Dimas untuk mengisi porsi menu dan mengirim closing.',
      'Masuk sebagai Arif untuk meninjau, mengunci closing, dan menyimpan laporan Excel.',
      'Masuk sebagai Dewi untuk mencoba pengaturan menu, bahan, dan outlet.'
    ],
    roles:{EMPLOYEE:'Staf',SUPERVISOR:'Penyelia',ADMIN:'Admin'},
    username:'Nama pengguna', password:'Kata sandi', expired:'Sesi berakhir', back:'Kembali ke halaman latihan',
    quota:'Kuota sesi sedang penuh. Coba lagi nanti atau gunakan simulasi browser.',
    install:'Buka file yang diunduh, lalu setujui instalasi dari browser jika Android meminta izin.',
  },
  en: {
    title:'Closing Count Demo', intro:'Try the end-of-day closing workflow with your own practice outlet and sample data.',
    download:'Download Android APK', browser:'Open browser simulation', start:'Start a practice session',
    before:'A session lasts 8 hours. Each session starts with two menu items and three sample ingredients.',
    after:'Copy the credentials before leaving this page. All four accounts open the same practice outlet.',
    flow:[
      'Sign in as Rani or Dimas to enter menu quantities and submit a closing.',
      'Sign in as Arif to review, lock and export an Excel report.',
      'Sign in as Dewi to try menu, ingredient and outlet settings.'
    ],
    roles:{EMPLOYEE:'Staff',SUPERVISOR:'Supervisor',ADMIN:'Admin'},
    username:'Username', password:'Password', expired:'Session ends', back:'Back to practice page',
    quota:'The session limit has been reached. Try again later or use the browser simulation.',
    install:'Open the downloaded file and approve installation from your browser if Android asks.',
  },
};

const escapeHtml = value => String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);

export function page(locale, practice, quotaReached = false) {
  const copy = strings[locale];
  const actions = [
    '<a class="button" href="/recruiter/closing-count-demo.apk">'+copy.download+'</a>',
    '<a href="https://demo-lab.exvelabs.com/closing-count">'+copy.browser+'</a>',
  ].join('');
  const credentials = practice ? '<p>'+copy.after+'</p><p>'+copy.expired+' <time datetime="'+
    practice.expiresAt.toISOString()+'">'+new Intl.DateTimeFormat(locale==='id'?'id-ID':'en-GB',
      {dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Jakarta'}).format(practice.expiresAt)+
    ' WIB</time></p><div class="accounts">'+practice.accounts.map(account=>'<section data-role="'+account.role+'"><h2>'+
    escapeHtml(account.displayName)+' <small>'+copy.roles[account.role]+'</small></h2><dl><dt>'+
    copy.username+'</dt><dd class="username"><code>'+escapeHtml(account.username)+'</code></dd><dt>'+
    copy.password+'</dt><dd class="password"><code>'+escapeHtml(account.password)+'</code></dd></dl></section>').join('')+
    '</div><a href="/recruiter?lang='+locale+'">'+copy.back+'</a>' :
    '<p>'+copy.before+'</p>'+(quotaReached?'<p role="alert">'+copy.quota+'</p>':'')+
    '<form method="post" action="/recruiter/session?lang='+locale+'"><input type="hidden" name="request" value="'+randomUUID()+'"><button>'+copy.start+'</button></form>';
  return '<!doctype html><html lang="'+locale+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>'+copy.title+'</title>'+
    '<style>*{box-sizing:border-box}body{margin:0;background:#10151f;color:#edf3fb;font:16px/1.6 system-ui,sans-serif}main{max-width:850px;margin:auto;padding:40px 22px 72px}a{color:#85edf1}h1{font-size:clamp(2rem,7vw,3.9rem);line-height:1.12;margin:12px 0}h2{font-size:1.06rem;margin:0}p{max-width:65ch}a.button,button{font:inherit;font-weight:700;display:inline-block;padding:9px 14px;border-radius:9px;border:0;background:#a7f3d0;color:#10241e;text-decoration:none;cursor:pointer}.actions{display:flex;align-items:center;flex-wrap:wrap;gap:16px}.accounts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,278px),1fr));gap:12px;margin:22px 0}.accounts section{background:#1d2939;border:1px solid #34465d;border-radius:10px;padding:14px}dd{margin:0 0 8px;overflow-wrap:anywhere}dt,small{color:#afbed0}li{margin:4px 0}:focus-visible{outline:2px solid #fff;outline-offset:4px}</style></head><body><main><a href="https://exvelabs.com'+(locale==='id'?'/id':'')+'/works/closing-count">Exve Labs</a><h1>'+
    copy.title+'</h1><p>'+copy.intro+'</p><div class="actions">'+actions+'</div><p>'+copy.install+'</p><ol>'+copy.flow.map(step=>'<li>'+step+'</li>').join('')+'</ol>'+
    credentials+'</main></body></html>';
}
