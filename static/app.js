const $=(s,r=document)=>r.querySelector(s),app=$('#app');let user=null;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const api=async(p,o={})=>{const h={'X-Requested-With':'fetch'};let b=o.body;if(b&&!(b instanceof FormData)){h['Content-Type']='application/json';b=JSON.stringify(b)}
 try{const r=await fetch('/api'+p,{method:o.method||(b?'POST':'GET'),headers:h,body:b});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Something went wrong. Try again.');return d}
 catch(e){if(e instanceof TypeError)throw new Error('Network error. Check your connection.');throw e}};

// ── Voice Integration Engine (MediVoice) ────────────────────────────────────
const MediVoice = {
  recognition: null,
  isListening: false,
  muted: false,
  cachedVoices: [],

  init() {
    if ('speechSynthesis' in window) {
      const load = () => { this.cachedVoices = window.speechSynthesis.getVoices() || []; };
      load();
      if (window.speechSynthesis.onvoiceschanged !== undefined) window.speechSynthesis.onvoiceschanged = load;
    }
  },

  cleanForSpeech(text) {
    if (!text) return '';
    return text
      .replace(/\b1-0-1\b/g, 'one tablet in morning and one at night')
      .replace(/\b1-0-0\b/g, 'one tablet in morning')
      .replace(/\b0-0-1\b/g, 'one tablet at night')
      .replace(/\b1-1-1\b/g, 'one tablet morning, afternoon, and night')
      .replace(/\bOD\b/g, 'once daily')
      .replace(/\bBD\b|\bBID\b/g, 'twice daily')
      .replace(/\bTDS\b|\bTID\b/g, 'three times daily')
      .replace(/\bQID\b/g, 'four times daily')
      .replace(/\bHS\b/g, 'at bedtime')
      .replace(/\bmg\b/gi, 'milligrams')
      .replace(/\bml\b/gi, 'milliliters')
      .replace(/[*#_~]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  },

  speak(text, opts = {}) {
    if (!('speechSynthesis' in window) || this.muted) return;
    this.stop();
    const clean = this.cleanForSpeech(text);
    if (!clean) return;
    const u = new SpeechSynthesisUtterance(clean);
    u.rate = opts.rate || 0.95;
    u.pitch = opts.pitch || 1.0;
    const voices = this.cachedVoices.length ? this.cachedVoices : (window.speechSynthesis.getVoices() || []);
    const bestVoice = voices.find(v => v.lang === 'en-IN') || voices.find(v => v.lang.startsWith('en')) || voices[0];
    if (bestVoice) u.voice = bestVoice;
    if (opts.onStart) u.onstart = opts.onStart;
    u.onend = () => { if (opts.onEnd) opts.onEnd(); };
    u.onerror = () => { if (opts.onEnd) opts.onEnd(); };
    try { window.speechSynthesis.speak(u); } catch(e) {}
  },

  stop() {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  },

  isSpeaking() {
    return 'speechSynthesis' in window && window.speechSynthesis.speaking;
  },

  startListening(cb = {}, retryLang = null) {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      if (window._voiceFallbackAvailable && navigator.mediaDevices && window.MediaRecorder) {
        this.recordFallback(cb);
        return;
      }
      if (cb.onError) cb.onError('Speech recognition is not supported in this browser. Type your command below or click a quick command pill.');
      return;
    }

    this.stop();
    this.stopListening();

    const activeLang = retryLang || 'en-IN';
    let rec;
    try {
      rec = new SpeechRec();
      rec.continuous = false;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.lang = activeLang;
      this.recognition = rec;
    } catch(e) {
      if (cb.onError) cb.onError('Microphone initialization failed: ' + e.message);
      return;
    }

    this.isListening = true;
    const fab = $('#voice-fab');
    if (fab) fab.classList.add('listening');

    let processed = false;
    let latestTranscript = '';
    let hadError = false;
    let retrying = false;

    rec.onstart = () => {
      this.isListening = true;
      if (cb.onStart) cb.onStart();
    };

    rec.onresult = (e) => {
      let interim = '', final = '';
      for (let i = 0; i < e.results.length; ++i) {
        const txt = e.results[i][0].transcript || '';
        if (e.results[i].isFinal) final += txt;
        else interim += txt;
      }
      const combined = (final || interim).trim();
      if (combined) latestTranscript = combined;
      if (cb.onTranscript) cb.onTranscript(combined, !!final);
      if (final.trim() && !processed) {
        processed = true;
        this.stopListening();
        this.processCommand(final.trim(), cb);
      }
    };

    rec.onerror = (e) => {
      hadError = true;
      this.isListening = false;
      if (fab) fab.classList.remove('listening');
      if (e.error === 'aborted') return;

      if (e.error === 'network' && !retryLang) {
        retrying = true;
        this.stopListening();
        this.startListening(cb, 'en-US');
        return;
      }

      if (e.error === 'network' && window._voiceFallbackAvailable && navigator.mediaDevices && window.MediaRecorder) {
        retrying = true;
        this.stopListening();
        this.recordFallback(cb);
        return;
      }

      let msg = 'Voice recognition error: ' + (e.error || 'try speaking again');
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        msg = 'Microphone permission blocked. Please allow microphone access in your browser address bar.';
      } else if (e.error === 'no-speech') {
        msg = 'No speech detected. Click "Start Listening" and speak clearly.';
      } else if (e.error === 'audio-capture') {
        msg = 'No microphone found or it is in use by another app.';
      } else if (e.error === 'network') {
        msg = 'Browser speech service is unreachable (common in Brave or offline/firewalled networks). Type your command below or click a quick command pill.';
      }
      if (cb.onError) cb.onError(msg);
    };

    rec.onend = () => {
      if (retrying) return;
      this.isListening = false;
      if (this.recognition === rec) this.recognition = null;
      if (fab) fab.classList.remove('listening');
      if (!processed && latestTranscript) {
        processed = true;
        if (cb.onTranscript) cb.onTranscript(latestTranscript, true);
        this.processCommand(latestTranscript, cb);
        return;
      }
      if (cb.onEnd) cb.onEnd(!processed && !hadError && !latestTranscript);
    };

    try {
      rec.start();
    } catch(err) {
      this.isListening = false;
      this.recognition = null;
      if (fab) fab.classList.remove('listening');
      if (cb.onError) cb.onError('Could not start microphone: ' + err.message);
    }
  },

  async recordFallback(cb = {}) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks = [];
      const mr = new MediaRecorder(stream);
      this._mediaRecorder = mr;
      this._mediaStream = stream;
      this.isListening = true;
      if (cb.onStart) cb.onStart();

      mr.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) chunks.push(ev.data); };
      mr.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        this._mediaRecorder = null;
        this._mediaStream = null;
        this.isListening = false;
        if (cb.onEnd) cb.onEnd(false);
        if (!chunks.length) return;
        const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });
        const fd = new FormData();
        fd.append('audio', blob, 'command.webm');
        try {
          const res = await api('/voice/transcribe', { method: 'POST', body: fd });
          const t = (res && res.transcript || '').trim();
          if (t) {
            if (cb.onTranscript) cb.onTranscript(t, true);
            this.processCommand(t, cb);
          } else if (cb.onError) {
            cb.onError('Could not hear any command. Try typing below.');
          }
        } catch(err) {
          if (cb.onError) cb.onError(err.message || 'Voice transcription failed.');
        }
      };
      mr.start();
      this._fallbackTimer = window.setTimeout(() => {
        if (mr.state === 'recording') mr.stop();
      }, 5000);
    } catch(err) {
      this.isListening = false;
      if (cb.onError) cb.onError('Microphone access denied or unavailable. Type your command below.');
    }
  },

  stopListening() {
    this.isListening = false;
    if (this._fallbackTimer) {
      clearTimeout(this._fallbackTimer);
      this._fallbackTimer = null;
    }
    if (this._mediaRecorder && this._mediaRecorder.state === 'recording') {
      try { this._mediaRecorder.stop(); } catch(e) {}
    }
    if (this._mediaStream) {
      try { this._mediaStream.getTracks().forEach(t => t.stop()); } catch(e) {}
      this._mediaStream = null;
    }
    if (this.recognition) {
      const old = this.recognition;
      this.recognition = null;
      old.onstart = old.onresult = old.onerror = old.onend = null;
      try { old.abort(); } catch(e) {}
    }
    const fab = $('#voice-fab');
    if (fab) fab.classList.remove('listening');
  },

  async processCommand(transcript, cb = {}) {
    const raw = transcript.toLowerCase();
    let reply = '';

    if (raw.includes('taken') || raw.includes('took') || raw.includes('take dose') || raw.includes('log dose')) {
      try {
        const dueList = await api('/reminders/due').catch(() => []);
        if (dueList && dueList.length) {
          let target = dueList[0];
          for (const d of dueList) {
            if (raw.includes(d.name.toLowerCase())) { target = d; break; }
          }
          await api('/doses/' + target.id, { body: { status: 'taken' } });
          reply = `Logged your ${target.name} dose as taken. Excellent adherence!`;
          const cal = $('#cal-date');
          if (cal && typeof loadTimeline === 'function') loadTimeline(cal.value);
        } else {
          reply = 'I checked your schedule, but there are no pending doses waiting to be taken right now.';
        }
      } catch(e) { reply = 'Could not update dose: ' + e.message; }
    } else if (raw.includes('skip')) {
      try {
        const dueList = await api('/reminders/due').catch(() => []);
        if (dueList && dueList.length) {
          let target = dueList[0];
          for (const d of dueList) {
            if (raw.includes(d.name.toLowerCase())) { target = d; break; }
          }
          await api('/doses/' + target.id, { body: { status: 'skipped' } });
          reply = `Marked your ${target.name} dose as skipped.`;
          const cal = $('#cal-date');
          if (cal && typeof loadTimeline === 'function') loadTimeline(cal.value);
        } else {
          reply = 'There are no pending doses to skip right now.';
        }
      } catch(e) { reply = 'Error skipping dose: ' + e.message; }
    } else if (raw.includes('medicine') || raw.includes('schedule') || raw.includes('what are my') || raw.includes('routine')) {
      try {
        const meds = await api('/medicines').catch(() => []);
        if (meds && meds.length) {
          const list = meds.map(m => `${m.name} ${m.strength || ''}, ${m.frequency || ''}`).join('. ');
          reply = `You have ${meds.length} active medications scheduled: ${list}.`;
        } else {
          reply = 'You do not have any active medicines registered yet. Scan or upload a prescription to get started.';
        }
      } catch(e) { reply = 'Could not retrieve medicines: ' + e.message; }
    } else if (raw.includes('guidance') || raw.includes('summary') || raw.includes('ai') || raw.includes('how to take') || raw.includes('advice')) {
      if (window._lastSummaryText) {
        reply = window._lastSummaryText;
      } else {
        try {
          const s = await api('/medicines/summary');
          reply = s.summary || 'No active summary available.';
        } catch(e) { reply = 'Could not load clinical guidance: ' + e.message; }
      }
    } else if (raw.includes('pharmacy') || raw.includes('chemist') || raw.includes('store') || raw.includes('buy') || raw.includes('1mg')) {
      const loc = $('#map') || $('section:has(#map)');
      if (loc) loc.scrollIntoView({ behavior: 'smooth' });
      reply = 'Opened the Medicine Locator. You can order online via Tata 1mg or explore nearby pharmacies on Google Maps.';
    } else if (raw.includes('dashboard') || raw.includes('home') || raw.includes('scan') || raw.includes('upload')) {
      location.hash = '#/dash';
      reply = 'Navigated to your dashboard. You can upload or scan a prescription here.';
    } else if (raw.includes('stop') || raw.includes('quiet') || raw.includes('silence') || raw.includes('mute')) {
      this.stop();
      if (cb.onReply) cb.onReply('Audio playback stopped.', false);
      return;
    } else {
      reply = `I heard: "${transcript}". You can ask: "What are my medicines today?", "Mark Metformin as taken", "Read AI guidance", or "Find pharmacies".`;
    }

    if (cb.onReply) cb.onReply(reply, true);
    this.speak(reply);
  }
};
MediVoice.init();
// analytics + error tracking (client): privacy-friendly, only if configured
fetch('/config.json').then(r=>r.ok?r.json():{}).then(c=>{window._voiceFallbackAvailable=!!c.voice_fallback;if(c.plausible){const s=document.createElement('script');s.defer=1;s.dataset.domain=c.plausible;s.src='https://plausible.io/js/script.js';document.head.append(s)}}).catch(()=>{});
addEventListener('error',e=>navigator.sendBeacon&&navigator.sendBeacon('/api/log',JSON.stringify({m:e.message})));
// mouse effects: spotlight glow + per-card hover light (60fps throttled)
let _mTick=false;
addEventListener('mousemove',e=>{
 if(!_mTick){
  requestAnimationFrame(()=>{
   const g=$('#glow');if(g){g.style.left=e.clientX+'px';g.style.top=e.clientY+'px'}
   const c=e.target.closest?.('.card');
   if(c){const r=c.getBoundingClientRect();c.style.setProperty('--x',e.clientX-r.left+'px');c.style.setProperty('--y',e.clientY-r.top+'px')}
   _mTick=false;
  });
  _mTick=true;
 }
});
addEventListener('scroll',()=>{$('#bar').style.width=scrollY/(document.body.scrollHeight-innerHeight)*100+'%'});
function motion(){ // scroll-triggered Anime.js reveals + text split
 const h=$('.hero h1');if(h&&!h.dataset.s){h.dataset.s=1;h.innerHTML=h.textContent.split(' ').map(w=>`<span class=w>${w}</span>`).join(' ');anime({targets:'.hero .w',opacity:[0,1],translateY:[30,0],delay:anime.stagger(90),easing:'easeOutExpo',duration:900});anime({targets:'.hero p,.hero .btn',opacity:[0,1],translateY:[20,0],delay:anime.stagger(120,{start:500})})}
 const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){io.unobserve(e.target);anime({targets:e.target,opacity:1,translateY:0,duration:800,easing:'easeOutCubic',delay:+e.target.dataset.d||0})}}),{threshold:.15});
 document.querySelectorAll('.rev').forEach((el,i)=>{el.dataset.d=(i%4)*80;io.observe(el)});
 document.querySelectorAll('.count').forEach(el=>io.observe(el))}
const nav=()=>$('#nav').innerHTML=user?`<a href=#/dash>Dashboard</a><button class="btn ghost" id=lo>Log out</button>`:`<a class=hide href=#/login>Log in</a><a class=btn href=#/signup>Get started</a>`;
const slides=[['Scan','Upload a photo or use your camera. The image is cleaned and read with OCR.'],['Understand','Notations like 1-0-1, OD, BD and TDS become a plain daily schedule.'],['Confirm','You always review and correct what was read before anything is saved.'],['Remember','Browser notifications at each dose time with Taken, Snooze and Skip.'],['Locate','Online pharmacy links and a map of stores near you.']];
const landing=()=>`<section class=hero><h1>Never misread a prescription or miss a dose again</h1><p>MediAssist scans your prescription, builds a clear schedule, reminds you on time and shows where to buy each medicine.</p><p><a class=btn href=#/signup>Create free account</a></p></section>
<section><h2 class=rev>How it works</h2><div class=slider id=sl>${slides.map((s,i)=>`<div class="card rev"><small>Step ${i+1}</small><h3>${s[0]}</h3><p>${s[1]}</p></div>`).join('')}</div><div class=ctrl><button class="btn ghost" data-sl=-1>Previous</button><button class="btn ghost" data-sl=1>Next</button></div></section>
<section><h2 class=rev>Built around the problem</h2><div class=grid><div class="card rev"><h3>Handwriting is hard</h3><p>Abbreviations are easy to misread. MediAssist expands them and asks you to confirm.</p></div><div class="card rev"><h3>Doses get missed</h3><p>Scheduled reminders with one-tap logging keep treatment on track.</p></div><div class="card rev"><h3>Finding medicine takes time</h3><p>Nearby store map and online pharmacy search in one place.</p></div></div></section>`;
const form=(id,fields,btn,extra='')=>`<section><h1>${id}</h1><form id=f novalidate>${fields.map(([n,l,t])=>`<label>${l}<input name=${n} type=${t} required autocomplete=${n==='password'?(id==='Log in'?'current-password':'new-password'):'email'}></label>`).join('')}<div class=err id=err role=alert></div><button class=btn id=sb>${btn}</button></form>${extra}</section>`;
function bind(fn){const f=$('#f');f.onsubmit=async e=>{e.preventDefault();const b=$('#sb'),er=$('#err'),d=Object.fromEntries(new FormData(f));er.textContent='';
 if(d.email!==undefined&&!/^\S+@\S+\.\S+$/.test(d.email))return er.textContent='Enter a valid email address.';
 if(d.password!==undefined&&d.password.length<8)return er.textContent='Password must be at least 8 characters.';
 b.disabled=true;b.innerHTML='<span class=spin></span>';try{await fn(d)}catch(x){er.textContent=x.message}b.disabled=false;b.textContent=b.dataset.t||'Submit'}}
const routes={
 '':()=>{app.innerHTML=landing();motion();$('[data-sl="-1"]').onclick=()=>$('#sl').scrollBy({left:-340,behavior:'smooth'});$('[data-sl="1"]').onclick=()=>$('#sl').scrollBy({left:340,behavior:'smooth'});
  const s=$('#sl');let dn=0,sx=0;s.onmousedown=e=>{dn=1;sx=e.pageX+s.scrollLeft};addEventListener('mouseup',()=>dn=0);s.onmousemove=e=>{if(dn)s.scrollLeft=sx-e.pageX}},
 signup:()=>{app.innerHTML=form('Create account',[['email','Email','email'],['password','Password (8+ characters)','password']],'Sign up','<p>Have an account? <a href=#/login>Log in</a></p>');bind(async d=>{const res=await api('/register',{body:d});$('#f').innerHTML=`<p class=ok>${res.message||'Check your inbox for a verification link, then log in.'}</p>`})},
 login:()=>{app.innerHTML=form('Log in',[['email','Email','email'],['password','Password','password']],'Log in','<p><a href=#/forgot>Forgot password?</a> | <a href=#/signup>Create account</a></p>');bind(async d=>{await api('/login',{body:d});localStorage.setItem('ma_auth','1');await boot();location.hash='#/dash'})},
 forgot:()=>{app.innerHTML=form('Reset password',[['email','Email','email']],'Send link');bind(async d=>{await api('/forgot',{body:d});$('#f').innerHTML='<p class=ok>If that email has an account, a reset link is on its way.</p>'})},
 reset:t=>{app.innerHTML=form('New password',[['password','New password','password']],'Save password');bind(async d=>{await api('/reset',{body:{...d,token:t}});location.hash='#/login'})},
 verify:async t=>{app.innerHTML='<section><span class=spin></span> Verifying...</section>';try{await api('/verify',{body:{token:t}});app.innerHTML='<section><h1>Email verified</h1><a class=btn href=#/login>Log in</a></section>'}catch(e){app.innerHTML=`<section><h1>Verification failed</h1><p class=err>${e.message}</p></section>`}},
 dash:async()=>{
  if(!user){
    app.innerHTML='<section><span class=spin></span> Checking session...</section>';
    try{user=(await api('/me')).user}catch{user=null}
    nav();
  }
  if(!user)return location.hash='#/login';
  app.innerHTML='<section><span class=spin></span> Loading...</section>';let m=[];try{m=await api('/medicines')}catch(e){app.innerHTML=`<section class=err>${e.message}</section>`;return}
  const todayStr=new Date().toISOString().slice(0,10);
  app.innerHTML=`<section><h1>Your medicines</h1>
  <div class=card>
    <h3>Scan a prescription</h3>
    <p style="color:var(--mut);font-size:14px;margin:0 0 14px">Upload a prescription photo from your gallery or capture one with your camera.</p>
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
      <label class="btn" style="cursor:pointer;margin:0;display:inline-flex;align-items:center;gap:8px">
        Choose from Gallery / Files
        <input type=file id=img accept="image/*" style="display:none">
      </label>
      <label class="btn ghost" style="cursor:pointer;margin:0;display:inline-flex;align-items:center;gap:8px">
        Take Photo with Camera
        <input type=file id=cam accept="image/*" capture=environment style="display:none">
      </label>
    </div>
    <div class=err id=serr></div>
    <div id=draft></div>
  </div>

  <h2>AI Consumption & Timing Summary</h2>
  <div class=card id=ai-summary-box>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <span class="badge" id=ai-badge style="background:#ea580c;color:#fff;box-shadow:0 2px 6px rgba(234,88,12,0.3)">AI Clinical Guidance</span>
        <button class="btn sm btn-voice" id=btn-voice-summary style="display:none;background:#0f172a;color:#fff">🔊 Listen to Regimen</button>
      </div>
      <button class="btn ghost sm" id=btn-reload-summary>Refresh Summary</button>
    </div>
    <div id=ai-summary-body><span class=spin></span> Analyzing your medications and consumption timing...</div>
  </div>

  <h2>Timeline & History Calendar</h2>
  <div class=card>
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:14px">
      <button class="btn ghost sm" id=cal-prev>&lt; Previous</button>
      <input type=date id=cal-date value="${todayStr}" style="width:auto;min-width:160px;padding:8px 12px">
      <button class="btn ghost sm" id=cal-next>Next &gt;</button>
      <button class="btn sm" id=cal-today>Today</button>
    </div>
    <div id=timeline-content><span class=spin></span> Loading timeline...</div>
  </div>

  <h2>Schedule</h2>
  ${m.length?`
  <div id=batch-bar style="display:none;margin-bottom:12px;padding:10px 14px;background:rgba(239,68,68,0.1);border:1px solid rgba(239,68,68,0.3);border-radius:8px;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
    <span id=batch-count style="font-weight:600">0 medicines selected</span>
    <button class="btn danger sm" id=batch-del-btn>Delete Selected Medicines</button>
  </div>
  <div class=card style="overflow-x:auto"><table>
    <tr>
      <th style="width:36px;text-align:center"><input type=checkbox id=select-all title="Select all medicines"></th>
      <th>Medicine</th><th>Frequency</th><th>Times</th><th>Days</th><th>Buy Online</th><th>Action</th>
    </tr>
    ${m.map(x=>`<tr data-mid="${x.id}">
      <td style="text-align:center"><input type=checkbox class=med-cb data-id="${x.id}"></td>
      <td><b>${esc(x.name)}</b> ${esc(x.strength)}</td>
      <td>${esc(x.freq)}</td>
      <td>${x.times.join(', ')}</td>
      <td>${x.days}d</td>
      <td><a href="https://www.1mg.com/search/all?name=${encodeURIComponent(x.name)}" target=_blank rel="noopener">1mg</a></td>
      <!-- online pharmacy provider: 1mg.com (reference: netmeds.com) -->
      <td><button class="btn danger sm del-med" data-id="${x.id}">Delete</button></td>
    </tr>`).join('')}
  </table></div>`:'<div class=empty>No medicines yet. Scan your first prescription above.</div>'}

  <h2>Nearby pharmacies</h2>
  <div style="margin-bottom:12px">
    <a class="btn" style="background:#4285f4;color:#fff;text-decoration:none;display:inline-block" href="https://www.google.com/maps/search/pharmacies+near+me/" target=_blank rel=noopener id=gmaps-start>Open Google Maps Nearby</a>
  </div>
  <div id=map hidden></div>
  <div id=map-status></div>

  <h2>Telegram Bot</h2>
  <div class=card id=tg-card>
    <p style="margin:0 0 10px;color:var(--mut)">Scan prescriptions and receive dose reminders directly inside Telegram.</p>
    <div id=tg-status-box><span class=spin></span> Checking Telegram connection...</div>
  </div>

  <h2>Account</h2><button class="btn danger" id=del>Delete my account</button></section>`;

  $('#img').onchange=scan;const cam=$('#cam');if(cam)cam.onchange=scan;
  const locBtn=$('#loc');if(locBtn)locBtn.onclick=nearby;
  const sBtn=$('#search-btn');
  if(sBtn){
    sBtn.onclick=()=>{ searchArea($('#area').value); };
    $('#area').onkeydown=e=>{ if(e.key==='Enter'){ e.preventDefault(); searchArea($('#area').value); } };
  }

  const updateBatchState=()=>{
    const cbs=Array.from(document.querySelectorAll('.med-cb'));
    const checked=cbs.filter(c=>c.checked);
    const bBar=$('#batch-bar');
    const bCount=$('#batch-count');
    const selAll=$('#select-all');
    if(selAll)selAll.checked=cbs.length>0&&checked.length===cbs.length;
    if(bBar){
      if(checked.length>0){
        bBar.style.display='flex';
        bCount.textContent=checked.length+' medicine'+(checked.length>1?'s':'')+' selected';
      }else{
        bBar.style.display='none';
      }
    }
  };

  const selAll=$('#select-all');
  if(selAll){
    selAll.onchange=()=>{
      document.querySelectorAll('.med-cb').forEach(c=>c.checked=selAll.checked);
      updateBatchState();
    };
  }

  document.querySelectorAll('.med-cb').forEach(c=>{
    c.onchange=updateBatchState;
  });

  const bDelBtn=$('#batch-del-btn');
  if(bDelBtn){
    bDelBtn.onclick=async()=>{
      const selected=Array.from(document.querySelectorAll('.med-cb:checked')).map(c=>+c.getAttribute('data-id'));
      if(!selected.length)return;
      if(confirm('Delete '+selected.length+' selected medicine'+(selected.length>1?'s':'')+' and all upcoming doses?')){
        bDelBtn.disabled=true;
        bDelBtn.textContent='Deleting...';
        try{
          await api('/medicines/batch-delete',{body:{ids:selected}});
          routes.dash();
        }catch(err){
          alert(err.message||'Failed to delete selected medicines.');
          bDelBtn.disabled=false;
          bDelBtn.textContent='Delete Selected Medicines';
        }
      }
    };
  }

  document.querySelectorAll('.del-med').forEach(btn=>{
    btn.onclick=async()=>{
      const mid=btn.getAttribute('data-id');
      if(confirm('Are you sure you want to delete this medicine and its upcoming doses?')){
        btn.disabled=true;
        try{
          await api('/medicines/'+mid,{method:'DELETE'});
          routes.dash();
        }catch(err){
          alert(err.message||'Failed to delete medicine.');
          btn.disabled=false;
        }
      }
    };
  });

  const loadTimeline=async(dStr)=>{
    const box=$('#timeline-content');
    if(!box)return;
    box.innerHTML='<span class=spin></span> Loading doses...';
    try{
      const data=await api('/timeline?date='+dStr);
      const doses=data.doses||[];
      if(!doses.length){
        box.innerHTML='<p class="empty" style="padding:20px">No scheduled doses for '+esc(dStr)+'.</p>';
        return;
      }
      box.innerHTML=doses.map(d=>{
        const timePart=(d.due||'').split(' ')[1]||d.due;
        let badgeClass='badge pending';
        let statusLabel='Pending';
        if(d.status==='taken'){badgeClass='badge taken';statusLabel='Taken';}
        else if(d.status==='skipped'){badgeClass='badge skipped';statusLabel='Skipped';}
        const actions=d.status==='pending'?`<div style="display:flex;gap:6px"><button class="btn sm log-dose-btn" data-id="${d.id}" data-st="taken">Take Dose</button><button class="btn ghost sm log-dose-btn" data-id="${d.id}" data-st="skipped">Skip</button></div>`:`<span class="${badgeClass}">${statusLabel}</span>`;
        return `<div class=timeline-item><div><span class="badge" style="background:#18181b;color:#f4f4f5;margin-right:8px;font-family:monospace">${esc(timePart)}</span><b>${esc(d.name)}</b> <span style="color:var(--mut)">${esc(d.strength||'')}</span></div><div>${actions}</div></div>`;
      }).join('');
      box.querySelectorAll('.log-dose-btn').forEach(b=>{
        b.onclick=async()=>{
          const did=b.getAttribute('data-id');
          const st=b.getAttribute('data-st');
          b.disabled=true;
          try{
            await api('/doses/'+did,{body:{status:st}});
            loadTimeline($('#cal-date').value);
          }catch(e){
            alert(e.message);
            b.disabled=false;
          }
        };
      });
    }catch(err){box.innerHTML=`<p class=err>${err.message}</p>`}
  };

  const cInput=$('#cal-date');
  if(cInput){
    cInput.onchange=()=>loadTimeline(cInput.value);
    $('#cal-today').onclick=()=>{ cInput.value=todayStr; loadTimeline(todayStr); };
    $('#cal-prev').onclick=()=>{
      const d=new Date(cInput.value||todayStr);
      d.setDate(d.getDate()-1);
      cInput.value=d.toISOString().slice(0,10);
      loadTimeline(cInput.value);
    };
    $('#cal-next').onclick=()=>{
      const d=new Date(cInput.value||todayStr);
      d.setDate(d.getDate()+1);
      cInput.value=d.toISOString().slice(0,10);
      loadTimeline(cInput.value);
    };
    loadTimeline(todayStr);
  }

  const loadSummary=async()=>{
    const box=$('#ai-summary-body');
    if(!box)return;
    box.innerHTML='<span class=spin></span> Generating clinical timing regimen...';
    try{
      const data=await api('/medicines/summary');
      if(!data.total_medications){
        box.innerHTML='<p class="empty" style="padding:16px">No active medicines scheduled. Scan or enter a prescription to see smart consumption instructions.</p>';
        const vb=$('#btn-voice-summary');if(vb)vb.style.display='none';
        return;
      }
      const badge=$('#ai-badge');
      if(badge&&data.source&&data.source.includes('Gemini')){
        badge.textContent='Google Gemini 1.5 Flash (Live AI)';
        badge.style.background='#c2410c';
      }
      window._lastSummaryText = data.summary || '';
      if(data.guidelines && data.guidelines.length){
        window._lastSummaryText += '. Doctor Instructions: ' + data.guidelines.map(g=>`${g.medicine}, ${g.timing}: ${g.instructions}`).join('. ');
      }
      const vBtn=$('#btn-voice-summary');
      if(vBtn){
        vBtn.style.display='inline-flex';
        vBtn.onclick=()=>{
          if(MediVoice.isSpeaking()){
            MediVoice.stop();
            vBtn.innerHTML='🔊 Listen to Regimen';
            vBtn.classList.remove('speaking');
          }else{
            vBtn.innerHTML='⏹ Stop Audio';
            vBtn.classList.add('speaking');
            MediVoice.speak(window._lastSummaryText, {
              onEnd:()=>{
                vBtn.innerHTML='🔊 Listen to Regimen';
                vBtn.classList.remove('speaking');
              }
            });
          }
        };
      }
      let html=`<p style="font-size:15px;line-height:1.6;margin-bottom:14px"><b>Regimen Overview:</b> ${esc(data.summary)}</p>`;
      const slots=data.slots||{};
      const slotDefs=[
        {key:'morning',title:'Morning (Breakfast / Empty Stomach)',color:'#ea580c'},
        {key:'afternoon',title:'Afternoon (Lunch)',color:'#f97316'},
        {key:'evening',title:'Evening (Dinner)',color:'#c2410c'},
        {key:'night',title:'Night (Bedtime)',color:'#18181b'}
      ];
      html+='<div class=grid style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-bottom:16px">';
      slotDefs.forEach(s=>{
        const items=slots[s.key]||[];
        if(items.length){
          html+=`<div class=slot-card style="border-left:4px solid ${s.color}"><b style="color:${s.color};display:block;margin-bottom:6px">${s.title}</b>${items.map(it=>`<div style="font-size:14px;margin-bottom:6px"><b>${esc(it.name)}</b> <span style="font-family:monospace;color:var(--mut)">(${esc(it.time)})</span><br><span style="color:var(--mut);font-size:12px">${esc(it.hint)}</span></div>`).join('')}</div>`;
        }
      });
      html+='</div>';
      if(data.guidelines&&data.guidelines.length){
        html+='<div style="margin-top:14px"><b style="font-size:14px;color:var(--mut);text-transform:uppercase;letter-spacing:.05em">Doctor Instructions & Precautions</b><div style="margin-top:8px;display:grid;gap:8px">';
        data.guidelines.forEach(g=>{
          html+=`<div style="padding:10px 12px;background:#f8fafc;border:1px solid var(--bd);border-radius:8px;box-shadow:0 1px 3px rgba(0,0,0,0.03)"><b>${esc(g.medicine)}:</b> <span style="color:#ea580c;font-weight:600">${esc(g.timing)}</span> - ${esc(g.instructions)} <i style="color:var(--mut)">(${esc(g.note)})</i></div>`;
        });
        html+='</div></div>';
      }
      box.innerHTML=html;
    }catch(err){box.innerHTML=`<p class=err>${err.message}</p>`}
  };

  const btnReload=$('#btn-reload-summary');
  if(btnReload)btnReload.onclick=loadSummary;
  loadSummary();

  const loadTelegramStatus=async()=>{
    const box=$('#tg-status-box');
    if(!box)return;
    try{
      const st=await api('/telegram/status');
      if(st.linked){
        const who=st.telegram_username?` (@${esc(st.telegram_username)})`:'';
        box.innerHTML=`<p class=ok style="margin:0 0 10px">Connected to Telegram${who}.</p><button class="btn ghost sm" id=tg-unlink>Disconnect Telegram</button>`;
        $('#tg-unlink').onclick=async()=>{
          await api('/telegram/unlink',{method:'POST',body:{}});
          loadTelegramStatus();
        };
      }else{
        box.innerHTML=`<button class="btn sm" id=tg-connect>Connect Telegram</button><div id=tg-link-result style="margin-top:10px"></div>`;
        $('#tg-connect').onclick=async()=>{
          const resBox=$('#tg-link-result');
          resBox.innerHTML='<span class=spin></span> Generating link code...';
          try{
            const lc=await api('/telegram/link-code',{method:'POST',body:{}});
            const deep=lc.deep_link?`<a class="btn sm" style="margin-right:8px" href="${esc(lc.deep_link)}" target=_blank rel=noopener>Open in Telegram</a>`:'';
            resBox.innerHTML=`<p style="margin:6px 0">Send <code>/link ${esc(lc.code)}</code> to your MediAssist Telegram bot (expires in ${lc.expires_minutes} min):</p>${deep}<button class="btn ghost sm" id=tg-refresh>Check Status</button>`;
            $('#tg-refresh').onclick=loadTelegramStatus;
          }catch(err){resBox.innerHTML=`<p class=err>${esc(err.message)}</p>`;}
        };
      }
    }catch(err){box.innerHTML=`<p class=err>${esc(err.message)}</p>`;}
  };
  loadTelegramStatus();

  $('#del').onclick=async()=>{if(confirm('Permanently delete your account and all data?')){await api('/account',{method:'DELETE'});user=null;nav();location.hash='#/'}};
  if(!user.onboarded)onboard();remind()},
 privacy:()=>doc('Privacy Policy',['What we collect','Your email, hashed password, uploaded prescription text and your medicine schedule. Images are processed in memory and not stored.','How we use it','Only to run your account, scan prescriptions and send reminders. We do not sell data.','Your rights','You can delete your account and all associated data at any time from the dashboard.','Contact','Add your contact email here before launch.']),
 terms:()=>doc('Terms of Service',['Assistive tool','MediAssist helps you organise medicines. It is not medical advice and does not replace a doctor or pharmacist.','Accuracy','OCR can be wrong. You must confirm every medicine and dose before saving.','Use','Do not misuse the service. We may suspend abusive accounts.','Liability','The service is provided as is. Have these terms reviewed by a lawyer before launch.'])};
const doc=(t,p)=>{app.innerHTML=`<section class=doc><h1>${t}</h1>${p.map((x,i)=>i%2?`<p>${x}</p>`:`<h2>${x}</h2>`).join('')}</section>`};
async function compressImage(file, maxDim = 1200) {
  return new Promise((resolve) => {
    if (!file || !file.type.startsWith('image/')) return resolve(file);
    const img = new Image();
    const reader = new FileReader();
    reader.onload = e => {
      img.onload = () => {
        let w = img.width, h = img.height;
        if (w <= maxDim && h <= maxDim) return resolve(file);
        if (w > h) { h = Math.round((h * maxDim) / w); w = maxDim; }
        else { w = Math.round((w * maxDim) / h); h = maxDim; }
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob(blob => resolve(blob || file), 'image/jpeg', 0.88);
      };
      img.onerror = () => resolve(file);
      img.src = e.target.result;
    };
    reader.onerror = () => resolve(file);
    reader.readAsDataURL(file);
  });
}

async function scan(e){
  const f = e.target.files[0];
  if(!f) return;
  $('#serr').textContent = '';
  $('#draft').innerHTML = '<span class=spin></span> Preparing & reading prescription (high-speed OCR)...';
  try {
    const compressed = await compressImage(f, 1200);
    const fd = new FormData();
    fd.append('image', compressed, 'prescription.jpg');
    const d = await api('/scan', { body: fd });
    if(!d.medicines || !d.medicines.length){
      $('#draft').innerHTML = '';
      $('#serr').textContent = 'No medicines detected. Try a clearer photo or confirm doctor handwriting.';
      return;
    }
    $('#draft').innerHTML = `<p><b>Prescription read successfully:</b> Review and correct before saving:</p>${d.medicines.map((x,i)=>`<div class=grid style="margin:8px 0"><input value="${esc(x.name)}" data-i=${i} data-k=name placeholder="Medicine name"><input value="${esc(x.strength)}" data-i=${i} data-k=strength placeholder="Strength (e.g. 500mg)"><input value="${x.times.join(',')}" data-i=${i} data-k=times placeholder="Times (08:00, 20:00)"><input type=number min=1 max=365 value=${x.days} data-i=${i} data-k=days placeholder="Days"></div>`).join('')}<button class=btn id=save>Confirm and save</button>`;
    $('#save').onclick = async () => {
      const saveBtn = $('#save');
      if (saveBtn.disabled) return;
      saveBtn.disabled = true;
      saveBtn.innerHTML = '<span class=spin></span> Saving schedule...';
      $('#serr').textContent = '';
      const meds = d.medicines.map((x,i)=>{
        const g = k => $(`[data-i="${i}"][data-k=${k}]`).value;
        return { ...x, name: g('name'), strength: g('strength'), times: g('times').split(',').map(s=>s.trim()), days: +g('days') };
      });
      try {
        await api('/prescriptions', { body: { raw: d.raw, medicines: meds } });
        saveBtn.textContent = 'Saved!';
        requestAnimationFrame(() => routes.dash());
      } catch(x) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Confirm and save';
        $('#serr').textContent = x.message;
      }
    };
  } catch(x) {
    $('#draft').innerHTML = '';
    $('#serr').textContent = x.message;
  }
}
let _mp = null;

const gmapsBtn = (q, label) => {
  const query = q || 'pharmacies+near+me';
  return `<div style="margin-top:12px"><a class="btn" style="background:#4285f4;color:#fff;text-decoration:none;display:inline-block" href="https://www.google.com/maps/search/pharmacies+near+${encodeURIComponent(query)}" target=_blank rel=noopener>Open "${esc(label || query)}" in Google Maps</a></div>`;
};

async function renderMapWithPharmacies(lat, lon, locationName){
  const m = $('#map');
  const errBox = $('#map-status');
  m.hidden = false;
  errBox.innerHTML = '<p class=ok><span class=spin></span> Loading nearby medical stores...</p>';

  if(_mp){ _mp.remove(); _mp = null; }
  try {
    _mp = L.map('map').setView([lat, lon], 14);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: 'OpenStreetMap',
      maxZoom: 19
    }).addTo(_mp);
    L.marker([lat, lon]).addTo(_mp).bindPopup(`<b>${esc(locationName || 'Selected Location')}</b>`).openPopup();
  } catch(e) {
    console.error('Map init error:', e);
  }

  const query = `[out:json][timeout:15];node[amenity=pharmacy](around:3500,${lat},${lon});out 30;`;
  const endpoints = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter'
  ];

  let found = 0;
  for(const ep of endpoints){
    try {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 6000);
      const r = await fetch(ep, {method: 'POST', body: query, signal: ctrl.signal});
      clearTimeout(tid);
      if(!r.ok) continue;
      const data = await r.json();
      if(data && data.elements && data.elements.length){
        data.elements.forEach(n => {
          if(_mp){
            const name = n.tags?.name || 'Medical Store / Pharmacy';
            L.marker([n.lat, n.lon]).addTo(_mp).bindPopup(`<b>${esc(name)}</b>`);
          }
        });
        found = data.elements.length;
        break;
      }
    } catch(e) {}
  }

  const queryLabel = locationName || `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  if(found > 0){
    errBox.innerHTML = `<p class=ok>Found ${found} pharmacies within 3.5 km of ${esc(queryLabel)}.</p>${gmapsBtn(`${lat},${lon}`, queryLabel)}`;
  } else {
    errBox.innerHTML = `<p class=err>No pharmacy data returned from OpenStreetMap for this specific area.</p>${gmapsBtn(`${lat},${lon}`, queryLabel)}`;
  }
}

async function searchArea(query){
  if(!query || !query.trim()){
    alert('Please enter an area, city, or pincode.');
    return;
  }
  const q = query.trim();
  const m = $('#map');
  const errBox = $('#map-status');
  errBox.innerHTML = `<p class=ok><span class=spin></span> Searching for "${esc(q)}"...</p>`;

  try {
    const geoUrl = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q)}&limit=1`;
    const res = await fetch(geoUrl, { headers: { 'Accept': 'application/json' } });
    const places = await res.json();
    if(!places || !places.length){
      errBox.innerHTML = `<p class=err>Could not find coordinates for "${esc(q)}".</p>${gmapsBtn(q, q)}`;
      return;
    }
    const lat = parseFloat(places[0].lat);
    const lon = parseFloat(places[0].lon);
    await renderMapWithPharmacies(lat, lon, places[0].display_name.split(',')[0]);
  } catch(e) {
    errBox.innerHTML = `<p class=err>Network error searching area.</p>${gmapsBtn(q, q)}`;
  }
}

async function nearby(){
  const m = $('#map');
  const errBox = $('#map-status');
  errBox.innerHTML = '<p class=ok><span class=spin></span> Requesting GPS location permission...</p>';

  if(!navigator.geolocation){
    errBox.innerHTML = `<p class=err>Geolocation is not supported by your browser. Use the manual search box above.</p>${gmapsBtn(null, 'your area')}`;
    return;
  }

  navigator.geolocation.getCurrentPosition(
    async p => {
      await renderMapWithPharmacies(p.coords.latitude, p.coords.longitude, 'Your Location');
    },
    err => {
      let guide = '';
      if(err.code === 1){
        guide = `
          <div style="background:rgba(239,68,68,0.1);border:1px solid rgba(239,68,68,0.3);border-radius:10px;padding:12px;margin:10px 0">
            <b style="color:#ef4444">Location Permission is Blocked in Browser</b>
            <p style="margin:6px 0;font-size:14px">Your browser has blocked location access for <code>http://localhost:5000</code>.</p>
            <p style="margin:4px 0;font-size:13px"><b>How to unblock in Chrome / Edge:</b></p>
            <ol style="margin:4px 0 8px 20px;font-size:13px;padding:0">
              <li>Click the <b>View site information / Tune icon</b> (left of the address bar next to <code>localhost:5000</code>).</li>
              <li>Change <b>Location</b> from <i>Block</i> to <b>Allow</b>.</li>
              <li>Refresh the page and click <i>Use my GPS location</i> again.</li>
            </ol>
            <p style="margin:0;font-size:13px"><i>Or simply enter your city or pincode in the search box above!</i></p>
          </div>
        `;
      } else if(err.code === 2){
        guide = `<p class=err>Location position unavailable. Please enable Windows Location in Windows Settings or use the manual search box above.</p>`;
      } else {
        guide = `<p class=err>Location request timed out. Use the manual search box above.</p>`;
      }
      errBox.innerHTML = guide + gmapsBtn(null, 'your current area');
    },
    { timeout: 8000, enableHighAccuracy: true }
  );
}
function onboard(){const st=['Scan a prescription photo.','Confirm the medicines it found.','Allow notifications to get reminders.'];let i=0;const d=document.createElement('div');d.className='modal';
 const r=()=>{d.innerHTML=`<div class=card><small>Step ${i+1} of 3</small><h2>${st[i]}</h2><button class=btn id=nx>${i<2?'Next':'Finish'}</button></div>`;$('#nx',d).onclick=async()=>{if(++i>2){await api('/onboarded',{method:'POST',body:{}});d.remove();user.onboarded=1;Notification?.requestPermission?.()}else r()}};r();document.body.append(d)}
let rt;function remind(){clearInterval(rt);const tick=async()=>{try{for(const x of await api('/reminders/due')){if(Notification.permission==='granted'){new Notification('Time for '+x.name,{body:'Open MediAssist to log this dose.'})}
 if(!window._lastSpokenDose||window._lastSpokenDose!==x.id){window._lastSpokenDose=x.id;MediVoice.speak('Reminder: Time for your '+x.name+' dose.')}
 if(!$('#r'+x.id)){app.insertAdjacentHTML('afterbegin',`<div class=card id=r${x.id} style="margin:16px 5vw">${esc(x.name)} due ${x.due.slice(11)} <button class=btn data-a=taken>Taken</button> <button class="btn ghost" data-a=snooze>Snooze 10m</button> <button class="btn ghost" data-a=skipped>Skip</button></div>`);$('#r'+x.id).onclick=async e=>{const a=e.target.dataset.a;if(a){await api('/doses/'+x.id,{body:{status:a}});$('#r'+x.id).remove()}}}}}catch{}};tick();rt=setInterval(tick,30000)}

function openVoiceAssistant() {
  let modal = $('#voice-modal');
  if (modal) modal.remove();
  modal = document.createElement('div');
  modal.className = 'modal';
  modal.id = 'voice-modal';
  modal.innerHTML = `
    <div class="card" style="max-width:480px;width:100%;position:relative;box-shadow:0 25px 50px -12px rgba(0,0,0,0.35)">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;border-bottom:1px solid var(--bd);padding-bottom:10px">
        <div style="display:flex;align-items:center;gap:8px">
          <span style="font-size:22px">🎙️</span>
          <div>
            <h3 style="margin:0;font-size:17px;color:#09090b">MediAssist Voice Assistant</h3>
            <small style="color:var(--mut)">Hands-free clinical voice controls</small>
          </div>
        </div>
        <button class="btn ghost sm" id="voice-close-btn" style="padding:4px 10px;font-size:16px">&times;</button>
      </div>

      <div class="voice-wave" id="voice-wave" style="display:none">
        <div class="vbar"></div><div class="vbar"></div><div class="vbar"></div><div class="vbar"></div><div class="vbar"></div>
      </div>

      <div id="voice-status" style="font-size:13.5px;color:var(--mut);text-align:center;margin:6px 0;font-weight:500">
        Click "Start Listening" or pick a sample command below.
      </div>

      <div id="voice-transcript-box" style="min-height:54px;background:#f8fafc;border:1px solid var(--bd);border-radius:10px;padding:12px;margin:10px 0;font-size:14px;color:#0f172a;line-height:1.5">
        <i style="color:var(--mut)">Speak naturally: "What are my medicines today?", "Mark Metformin as taken", or "Read AI guidance"...</i>
      </div>

      <div id="voice-reply-box" style="display:none;background:#fff7ed;border-left:4px solid #ea580c;border-radius:6px;padding:10px 12px;margin:10px 0;font-size:13.5px;color:#7c2d12;line-height:1.5"></div>

      <div style="display:flex;gap:10px;justify-content:center;align-items:center;margin:14px 0;flex-wrap:wrap">
        <button class="btn" id="voice-mic-toggle">🎙️ Start Listening</button>
        <button class="btn ghost" id="voice-stop-speech" style="display:none">⏹ Stop Voice</button>
      </div>

      <div style="font-size:12px;color:var(--mut);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:6px">Try Saying / Quick Commands:</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px" id="voice-pill-container">
        <span class="cmd-pill" data-cmd="What are my medicines today?">What are my medicines today?</span>
        <span class="cmd-pill" data-cmd="Read AI clinical guidance">Read AI guidance</span>
        <span class="cmd-pill" data-cmd="I took my medicine">Mark dose as taken</span>
        <span class="cmd-pill" data-cmd="Find pharmacy">Find pharmacies</span>
        <span class="cmd-pill" data-cmd="Go to dashboard">Go to dashboard</span>
      </div>

      <form id="voice-text-form" style="display:flex;gap:8px;margin-top:12px;width:100%">
        <input id="voice-text-input" placeholder="Or type a command (e.g. 'Read schedule')..." style="flex:1;padding:8px 12px;font-size:13.5px;border:1px solid var(--bd);border-radius:8px">
        <button class="btn sm" type="submit">Send</button>
      </form>
    </div>
  `;
  document.body.appendChild(modal);

  const closeBtn = $('#voice-close-btn', modal);
  const micToggle = $('#voice-mic-toggle', modal);
  const stopSpeech = $('#voice-stop-speech', modal);
  const wave = $('#voice-wave', modal);
  const status = $('#voice-status', modal);
  const transcriptBox = $('#voice-transcript-box', modal);
  const replyBox = $('#voice-reply-box', modal);
  const textForm = $('#voice-text-form', modal);
  const textInput = $('#voice-text-input', modal);

  closeBtn.onclick = () => {
    MediVoice.stopListening();
    MediVoice.stop();
    modal.remove();
  };

  micToggle.onclick = () => {
    if (MediVoice.isListening) {
      MediVoice.stopListening();
      micToggle.textContent = '🎙️ Start Listening';
      micToggle.classList.remove('danger');
      wave.style.display = 'none';
      status.textContent = 'Stopped listening.';
    } else {
      replyBox.style.display = 'none';
      transcriptBox.innerHTML = '<i style="color:var(--mut)">Listening... please speak clearly into your microphone...</i>';
      status.textContent = 'Listening for your voice command...';
      wave.style.display = 'flex';
      micToggle.textContent = '🛑 Stop Listening';
      micToggle.classList.add('danger');

      MediVoice.startListening({
        onStart: () => {
          status.textContent = 'Listening... Speak your command.';
          wave.style.display = 'flex';
        },
        onTranscript: (t, isFinal) => {
          transcriptBox.innerHTML = `<b>You said:</b> "${esc(t)}"`;
          if (isFinal) {
            status.textContent = 'Processing command...';
            wave.style.display = 'none';
            micToggle.textContent = '🎙️ Start Listening';
            micToggle.classList.remove('danger');
          }
        },
        onReply: (r, willSpeak) => {
          status.textContent = 'Command processed.';
          replyBox.style.display = 'block';
          replyBox.innerHTML = `<b>MediAssist:</b> ${esc(r)}`;
          if (willSpeak) stopSpeech.style.display = 'inline-block';
        },
        onError: (err) => {
          wave.style.display = 'none';
          status.textContent = err;
          micToggle.textContent = '🎙️ Start Listening';
          micToggle.classList.remove('danger');
          if (textInput && String(err).toLowerCase().includes('type your command')) {
            textInput.focus();
          }
        },
        onEnd: (silentEnd) => {
          wave.style.display = 'none';
          micToggle.textContent = '🎙️ Start Listening';
          micToggle.classList.remove('danger');
          if (silentEnd) {
            status.textContent = 'No speech detected. Click "Start Listening" and speak clearly, or type a command below.';
          }
        }
      });
    }
  };

  stopSpeech.onclick = () => {
    MediVoice.stop();
    stopSpeech.style.display = 'none';
  };

  modal.querySelectorAll('.cmd-pill').forEach(pill => {
    pill.onclick = () => {
      const cmd = pill.dataset.cmd;
      transcriptBox.innerHTML = `<b>Command:</b> "${esc(cmd)}"`;
      status.textContent = 'Processing command...';
      MediVoice.processCommand(cmd, {
        onReply: (r, willSpeak) => {
          replyBox.style.display = 'block';
          replyBox.innerHTML = `<b>MediAssist:</b> ${esc(r)}`;
          if (willSpeak) stopSpeech.style.display = 'inline-block';
        }
      });
    };
  });

  if (textForm) {
    textForm.onsubmit = (e) => {
      e.preventDefault();
      const val = textInput.value.trim();
      if (!val) return;
      textInput.value = '';
      transcriptBox.innerHTML = `<b>Typed Command:</b> "${esc(val)}"`;
      status.textContent = 'Processing command...';
      MediVoice.processCommand(val, {
        onReply: (r, willSpeak) => {
          replyBox.style.display = 'block';
          replyBox.innerHTML = `<b>MediAssist:</b> ${esc(r)}`;
          if (willSpeak) stopSpeech.style.display = 'inline-block';
        }
      });
    };
  }
}

async function boot(){
  try{user=(await api('/me')).user;if(user)localStorage.setItem('ma_auth','1');else localStorage.removeItem('ma_auth')}catch{user=null}
  nav();
  const lo=$('#lo');
  if(lo)lo.onclick=async()=>{localStorage.removeItem('ma_auth');await api('/logout',{method:'POST',body:{}});user=null;nav();location.hash='#/'};
  const fab=$('#voice-fab');
  if(fab)fab.onclick=openVoiceAssistant;
}
async function route(){
  MediVoice.stop();
  const[,p,a]=location.hash.split('/');
  scrollTo(0,0);
  if(!user&&localStorage.getItem('ma_auth')==='1'){try{user=(await api('/me')).user}catch{user=null}}
  (routes[p||'']||(()=>app.innerHTML='<section><h1>404</h1><a href=/>Home</a></section>'))(a);
  nav();
  const lo=$('#lo');
  if(lo)lo.onclick=async()=>{localStorage.removeItem('ma_auth');await api('/logout',{method:'POST',body:{}});user=null;nav();location.hash='#/'};
  const fab=$('#voice-fab');
  if(fab)fab.onclick=openVoiceAssistant;
}
addEventListener('hashchange',route);boot().then(route);
