/* =============================================================================
   simulator.js — شبیه‌ساز زندهٔ GitOps
   -----------------------------------------------------------------------------
   مدلی ساده‌شده اما وفادار از چرخهٔ GitOps:
     push → پایپلاین (build/test/image) → registry
     ArgoCD (خواندن دوره‌ای) → تشخیص واگرایی → اعمال → Kubernetes
   دو حلقهٔ آشتی جداگانه مدل شده‌اند:
     • حلقهٔ Kubernetes : تعداد pod‌ها را با ReplicaSet برابر نگه می‌دارد
     • حلقهٔ ArgoCD     : مشخصات کلاستر را با مخزن برابر نگه می‌دارد
   ========================================================================== */
(function () {
  'use strict';

  if (!document.getElementById('rig')) return;

  /* ------------------------------ زمان‌بندی ------------------------------- */
  var T = {
    step: 620,       // مدت هر پلهٔ پایپلاین
    podBoot: 850,    // Pending → Running
    podKill: 500,    // Terminating → حذف
    rollGap: 320,    // فاصلهٔ بین گام‌های به‌روزرسانی تدریجی
    pollMs: 4000,    // دورهٔ خواندن مخزن توسط آرگو
    heal: 900        // تأخیر ترمیم pod توسط کوبرنتیز
  };

  var $ = function (id) { return document.getElementById(id); };
  var W = window.Wires || { flow: function () {} };

  var el = {
    replicas: $('inReplicas'), tag: $('inTag'), dirty: $('dirty'),
    push: $('btnPush'), breakTests: $('chkBreak'), commitList: $('commitList'),
    steps: $('steps'), registry: $('registryList'),
    syncChip: $('syncChip'), healthChip: $('healthChip'), pollBar: $('pollBar'),
    diffBox: $('diffBox'), diffText: $('diffText'),
    autoSync: $('chkAutoSync'), selfHeal: $('chkSelfHeal'), sync: $('btnSync'),
    asState: $('asState'), shState: $('shState'),
    pods: $('pods'), desiredV: $('desiredV'), actualV: $('actualV'), actualWrap: $('actualWrap'),
    stream: $('stream'),
    drift: $('btnDrift'), driftImg: $('btnDriftImg'), kill: $('btnKill'), reset: $('btnReset')
  };

  var S, podSeq, timers;

  function initialState() {
    return {
      git: { replicas: 2, tag: 'v1.0.0' },
      commits: [], registry: ['v1.0.0'], pods: [],
      syncedRev: null, busy: false, pollT: 0
    };
  }

  var sleep = function (ms) {
    return new Promise(function (res) { timers.push(setTimeout(res, ms)); });
  };

  /* ------------------------------ رویدادها ------------------------------- */
  function log(src, text, cls) {
    var d = new Date();
    var ts = String(d.getHours()).padStart(2, '0') + ':' +
             String(d.getMinutes()).padStart(2, '0') + ':' +
             String(d.getSeconds()).padStart(2, '0');
    var line = document.createElement('div');
    line.className = 'ln';
    /* <bdi> جهت متن فارسی را از جهت پایهٔ LTR گزارش جدا می‌کند */
    line.innerHTML = '<span class="at">' + ts + '</span>' +
                     '<span class="src ' + src + '">' + src + '</span>' +
                     '<bdi class="' + (cls || '') + '">' + text + '</bdi>';
    el.stream.appendChild(line);
    el.stream.scrollTop = el.stream.scrollHeight;
    while (el.stream.childElementCount > 200) el.stream.removeChild(el.stream.firstChild);
  }

  /* -------------------------------- pod --------------------------------- */
  function sha() {
    var s = '';
    for (var i = 0; i < 7; i++) s += '0123456789abcdef'[Math.floor(Math.random() * 16)];
    return s;
  }
  function newPod(ver) { return { id: ++podSeq, ver: ver, status: 'pending' }; }
  function alivePods() {
    return S.pods.filter(function (p) { return p.status !== 'terminating'; });
  }
  /** وضعیت واقعی کلاستر، همان‌طور که آرگو آن را می‌بیند */
  function liveSpec() {
    var live = alivePods(), vers = {};
    live.forEach(function (p) { vers[p.ver] = (vers[p.ver] || 0) + 1; });
    var top = Object.keys(vers).sort(function (a, b) { return vers[b] - vers[a]; })[0];
    return { replicas: live.length, tag: top || '—', mixed: Object.keys(vers).length > 1 };
  }

  /* -------------------------------- رندر -------------------------------- */
  function renderPods() {
    var seen = {};
    S.pods.forEach(function (p) {
      seen[p.id] = true;
      var n = el.pods.querySelector('[data-pod="' + p.id + '"]');
      if (!n) {
        n = document.createElement('div');
        n.dataset.pod = p.id;
        n.innerHTML = '<i class="stripe"></i><div class="body">' +
                      '<span class="id"></span><span class="ver"></span><span class="st"></span></div>';
        el.pods.appendChild(n);
      }
      n.className = 'pod ' + p.status + (p.ver !== S.git.tag ? ' off' : '');
      n.querySelector('.id').textContent = 'pod-' + String(p.id).padStart(2, '0');
      n.querySelector('.ver').textContent = p.ver;
      n.querySelector('.st').textContent =
        p.status === 'running' ? 'Running' : p.status === 'pending' ? 'Pending' : 'Terminating';
    });
    [].slice.call(el.pods.children).forEach(function (n) {
      if (!seen[n.dataset.pod]) n.remove();
    });

    var live = liveSpec();
    el.desiredV.textContent = S.git.replicas + ' × ' + S.git.tag;
    el.actualV.textContent = live.replicas + ' × ' + (live.mixed ? 'mixed' : live.tag);
    el.actualWrap.classList.toggle('drift', !isInSync());
    renderRegistry();
  }

  function renderCommits() {
    el.commitList.innerHTML = '';
    S.commits.slice().reverse().forEach(function (c, i) {
      var li = document.createElement('li');
      li.className = (c.ok ? 'ok' : 'bad') + (i === 0 && c.ok ? ' head' : '');
      li.innerHTML = '<span class="mk">' + (c.ok ? '●' : '×') + '</span>' +
                     '<span class="sha">' + c.sha + '</span>' +
                     '<span class="msg">' + c.msg + '</span>';
      if (c.ok && i !== 0) {
        var b = document.createElement('button');
        b.className = 'undo';
        b.textContent = 'revert';
        b.onclick = function () { revertTo(c); };
        li.appendChild(b);
      }
      el.commitList.appendChild(li);
    });
  }

  function renderRegistry() {
    var live = liveSpec();
    el.registry.innerHTML = '';
    S.registry.forEach(function (t) {
      var li = document.createElement('li');
      if (t === live.tag) li.className = 'live';
      li.textContent = 'shop-api:' + t;
      el.registry.appendChild(li);
    });
  }

  function setStep(name, cls, dur) {
    var n = el.steps.querySelector('[data-st="' + name + '"]');
    if (!n) return;
    n.className = 'step' + (cls ? ' ' + cls : '');
    n.querySelector('.dur').textContent = dur || '';
  }
  function resetSteps() {
    ['checkout', 'build', 'test', 'image'].forEach(function (n) { setStep(n, '', ''); });
  }

  function chip(node, text, cls) {
    node.textContent = text;
    node.className = 'chip ' + cls;
  }

  function renderDiff() {
    var live = liveSpec(), out = [];
    if (live.replicas !== S.git.replicas) {
      out.push('<span class="del">- replicas: ' + live.replicas + '</span>');
      out.push('<span class="add">+ replicas: ' + S.git.replicas + '</span>');
    }
    if (live.tag !== S.git.tag) {
      out.push('<span class="del">- image: ' + (live.mixed ? 'mixed' : live.tag) + '</span>');
      out.push('<span class="add">+ image: ' + S.git.tag + '</span>');
    }
    if (out.length) { el.diffText.innerHTML = out.join('\n'); el.diffBox.hidden = false; }
    else el.diffBox.hidden = true;
  }

  function isInSync() {
    var live = liveSpec();
    return !live.mixed && live.replicas === S.git.replicas && live.tag === S.git.tag;
  }

  function validTag() { return /^[a-z0-9][a-z0-9._-]{0,20}$/i.test(el.tag.value.trim()); }

  function refreshDirty() {
    var dirty = Number(el.replicas.value) !== S.git.replicas || el.tag.value.trim() !== S.git.tag;
    el.dirty.hidden = !dirty;
    el.push.disabled = S.busy || !dirty || !validTag();
  }

  function setBusy(b) {
    S.busy = b;
    [el.drift, el.driftImg, el.kill, el.reset].forEach(function (x) { x.disabled = b; });
    refreshDirty();
    el.sync.disabled = b || isInSync() || el.autoSync.checked;
  }

  /* ============================== پایپلاین =============================== */
  async function pushCommit(desired, message, opts) {
    opts = opts || {};
    if (S.busy) return;
    setBusy(true);
    resetSteps();

    var c = { sha: sha(), msg: message, replicas: desired.replicas, tag: desired.tag, ok: false };
    S.commits.push(c);
    renderCommits();

    log('you', '$ git commit -am "' + message + '" && git push');
    log('git', 'commit ' + c.sha + ' روی main نشست؛ webhook به پایپلاین رفت.');
    W.flow('push');

    var fail = opts.forceOk ? false : el.breakTests.checked;

    setStep('checkout', 'run'); await sleep(T.step);
    setStep('checkout', 'ok', '0.6s'); log('ci', 'checkout ' + c.sha, 'ok');

    setStep('build', 'run'); await sleep(T.step);
    setStep('build', 'ok', '0.6s');
    log('ci', 'docker build → shop-api:' + desired.tag, 'ok');

    setStep('test', 'run'); await sleep(T.step + 260);
    if (fail) {
      setStep('test', 'bad', 'failed');
      setStep('image', 'bad', 'skipped');
      log('err', '۲ تست از ۱۸ شکست خورد — پایپلاین همین‌جا ایستاد.', 'err');
      log('argo', 'وضعیت مطلوب در مخزن جابه‌جا نشد، پس کلاستر هم دست‌نخورده می‌ماند.', 'warn');
      log('argo', 'ارزش اصلی همین‌جاست: کد معیوب هرگز به production نمی‌رسد.', 'dim');
      setBusy(false); renderCommits();
      return;
    }
    setStep('test', 'ok', '0.9s'); log('ci', '۱۸ تست سبز', 'ok');

    setStep('image', 'run'); await sleep(T.step);
    setStep('image', 'ok', '0.6s');
    W.flow('image');
    if (S.registry.indexOf(desired.tag) === -1) {
      S.registry.push(desired.tag);
      log('ci', 'push → registry/shop-api:' + desired.tag, 'ok');
    } else {
      log('ci', 'این image از قبل در registry بود — دوباره استفاده شد.', 'dim');
    }

    c.ok = true;
    S.git = { replicas: desired.replicas, tag: desired.tag };
    renderCommits(); renderPods();
    log('git', 'مانیفست production روی ' + c.sha + ' تثبیت شد.', 'ok');
    log('argo', 'آرگو هنوز خبر ندارد؛ تا خواندن بعدی مخزن صبر کنید.', 'dim');

    setBusy(false);
    refreshDirty();
  }

  /* ============================== حلقهٔ آرگو ============================== */
  function pollTick() {
    if (S.busy) return;
    S.pollT += 100;
    el.pollBar.style.width = Math.min(100, (S.pollT / T.pollMs) * 100) + '%';
    if (S.pollT >= T.pollMs) {
      S.pollT = 0;
      el.pollBar.style.width = '0%';
      W.flow('pull');
      argoCheck();
    }
  }

  async function argoCheck() {
    if (S.busy) return;
    renderDiff();

    if (isInSync()) {
      if (el.syncChip.textContent !== 'Synced') {
        chip(el.syncChip, 'Synced', 'good');
        log('argo', 'کلاستر با مخزن یکی است.', 'ok');
      }
      el.sync.disabled = true;
      return;
    }

    var head = S.commits.filter(function (c) { return c.ok; }).pop();
    var fromGit = (head ? head.sha : null) !== S.syncedRev;

    chip(el.syncChip, 'OutOfSync', 'warn');
    log('argo', fromGit
      ? 'اختلاف دیده شد: مخزن از کلاستر جلوتر است.'
      : 'اختلاف دیده شد: کلاستر دستی تغییر کرده (واگرایی).', 'warn');

    if (!(fromGit ? el.autoSync.checked : el.selfHeal.checked)) {
      log('argo', fromGit
        ? 'Auto Sync خاموش است — منتظر تأیید دستی می‌مانم.'
        : 'Self Heal خاموش است — واگرایی سر جایش می‌ماند.', 'warn');
      el.sync.disabled = false;
      return;
    }
    await doSync(fromGit);
  }

  async function doSync(fromGit) {
    if (S.busy) return;
    setBusy(true);
    chip(el.syncChip, 'Syncing', 'busy');
    chip(el.healthChip, 'Progressing', 'busy');
    W.flow('apply');
    log('argo', fromGit ? 'اعمال مانیفست مخزن روی کلاستر…'
                        : 'بازگرداندن کلاستر به آنچه در مخزن نوشته شده…');

    await reconcile();

    var head = S.commits.filter(function (c) { return c.ok; }).pop();
    S.syncedRev = head ? head.sha : null;
    chip(el.syncChip, 'Synced', 'good');
    chip(el.healthChip, 'Healthy', 'good');
    renderDiff();
    log('argo', 'کلاستر دقیقاً همان چیزی شد که در مخزن نوشته شده.', 'ok');
    setBusy(false);
  }

  /** به‌روزرسانی تدریجی (maxSurge=1، maxUnavailable=0) سپس هم‌ترازی تعداد */
  async function reconcile() {
    var want = S.git;

    while (alivePods().some(function (p) { return p.ver !== want.tag; })) {
      var p = newPod(want.tag);
      S.pods.push(p); renderPods();
      W.flow('kubelet');
      log('k8s', 'pod تازه با ' + want.tag + ' ساخته شد (Pending)');
      await sleep(T.podBoot);
      p.status = 'running'; renderPods();

      var old = alivePods().filter(function (x) { return x.ver !== want.tag; })[0];
      if (old) {
        old.status = 'terminating'; renderPods();
        log('k8s', 'pod قدیمی خاموش می‌شود — سرویس بدون قطعی می‌ماند.');
        await sleep(T.podKill);
        S.pods = S.pods.filter(function (x) { return x.id !== old.id; });
        renderPods();
      }
      await sleep(T.rollGap);
    }

    while (alivePods().length < want.replicas) {
      var np = newPod(want.tag);
      S.pods.push(np); renderPods();
      log('k8s', 'scale up (' + alivePods().length + '/' + want.replicas + ')');
      await sleep(T.podBoot);
      np.status = 'running'; renderPods();
    }
    while (alivePods().length > want.replicas) {
      var ex = alivePods()[alivePods().length - 1];
      ex.status = 'terminating'; renderPods();
      log('k8s', 'scale down — یک pod اضافه حذف شد.');
      await sleep(T.podKill);
      S.pods = S.pods.filter(function (x) { return x.id !== ex.id; });
      renderPods();
    }
  }

  /* ========================== تغییرات دستی (رضا) ========================= */
  async function driftScale() {
    if (S.busy) return;
    var target = alivePods().length === 5 ? 3 : 5;
    log('you', '$ kubectl scale deploy/shop-api --replicas=' + target, 'warn');
    setBusy(true);
    var live = liveSpec();
    while (alivePods().length < target) {
      var p = newPod(live.tag === '—' ? S.git.tag : live.tag);
      p.status = 'running'; S.pods.push(p); renderPods();
      await sleep(220);
    }
    while (alivePods().length > target) {
      var ex = alivePods()[alivePods().length - 1];
      S.pods = S.pods.filter(function (x) { return x.id !== ex.id; });
      renderPods();
      await sleep(220);
    }
    log('k8s', 'تعداد pod‌ها عوض شد — ولی هیچ commit‌ای این را ثبت نکرده.', 'warn');
    setBusy(false); renderDiff();
  }

  async function driftImage() {
    if (S.busy) return;
    log('you', '$ kubectl set image deploy/shop-api shop-api=shop-api:hotfix', 'warn');
    setBusy(true);
    for (var i = 0; i < S.pods.length; i++) {
      S.pods[i].ver = 'hotfix';
      renderPods();
      await sleep(200);
    }
    log('k8s', 'کلاستر روی hotfix رفت؛ مخزن هنوز ' + S.git.tag + ' می‌گوید.', 'warn');
    setBusy(false); renderDiff();
  }

  async function killPod() {
    if (S.busy) return;
    var live = alivePods();
    if (!live.length) return;
    var v = live[Math.floor(Math.random() * live.length)];
    log('you', '$ kubectl delete pod shop-api-' + v.id, 'warn');
    v.status = 'terminating'; renderPods();
    setBusy(true);
    await sleep(T.podKill);
    S.pods = S.pods.filter(function (x) { return x.id !== v.id; });
    renderPods();
    chip(el.healthChip, 'Degraded', 'bad');
    log('k8s', 'یک pod از دست رفت — ReplicaSet کمبود را دید.', 'warn');
    await sleep(T.heal);

    var p = newPod(v.ver);
    S.pods.push(p); renderPods();
    log('k8s', 'ترمیم خودکار: جایگزین بدون دخالت کسی ساخته شد.');
    await sleep(T.podBoot);
    p.status = 'running'; renderPods();
    chip(el.healthChip, 'Healthy', 'good');
    log('k8s', 'این حلقهٔ کوبرنتیز بود، نه آرگو — مشخصات اصلاً عوض نشده بود.', 'dim');
    setBusy(false);
  }

  /* -------------------------------- revert ------------------------------ */
  function revertTo(c) {
    if (S.busy) return;
    el.replicas.value = c.replicas;
    el.tag.value = c.tag;
    refreshDirty();
    log('you', '$ git revert → بازگشت به ' + c.sha);
    pushCommit({ replicas: c.replicas, tag: c.tag },
      'revert to ' + c.sha, { forceOk: true });
  }

  /* --------------------------------- ریست ------------------------------- */
  function reset(first) {
    timers.forEach(clearTimeout);
    timers = [];
    podSeq = 0;
    S = initialState();
    el.stream.innerHTML = '';
    el.pods.innerHTML = '';
    el.replicas.value = S.git.replicas;
    el.tag.value = S.git.tag;
    el.breakTests.checked = false;
    resetSteps();   /* پایپلاین در حالت بی‌کار می‌ماند تا اولین push */

    S.commits.push({ sha: sha(), msg: 'initial manifest', replicas: 2, tag: 'v1.0.0', ok: true });
    S.syncedRev = S.commits[0].sha;

    for (var i = 0; i < S.git.replicas; i++) {
      var p = newPod(S.git.tag);
      p.status = 'running';
      S.pods.push(p);
    }

    chip(el.syncChip, 'Synced', 'good');
    chip(el.healthChip, 'Healthy', 'good');
    renderPods(); renderCommits(); renderDiff();
    setBusy(false);

    log('argo', 'به مخزن infra وصل شد؛ اپلیکیشن shop-api تحت مدیریت است.', 'ok');
    log('k8s', S.git.replicas + ' pod با ' + S.git.tag + ' در حال اجراست.');
    if (!first) log('you', 'شبیه‌ساز ریست شد.', 'dim');
  }

  /* ------------------------------- رویدادها ----------------------------- */
  el.push.addEventListener('click', function () {
    var d = {
      replicas: Math.max(1, Math.min(8, Number(el.replicas.value) || 1)),
      tag: el.tag.value.trim()
    };
    el.replicas.value = d.replicas;
    var parts = [];
    if (d.tag !== S.git.tag) parts.push('image → ' + d.tag);
    if (d.replicas !== S.git.replicas) parts.push('replicas → ' + d.replicas);
    pushCommit(d, parts.join(', ') || 'update manifest');
  });

  el.replicas.addEventListener('input', refreshDirty);
  el.tag.addEventListener('input', refreshDirty);

  el.sync.addEventListener('click', function () {
    var head = S.commits.filter(function (c) { return c.ok; }).pop();
    doSync(head ? head.sha !== S.syncedRev : false);
  });

  el.autoSync.addEventListener('change', function () {
    el.asState.textContent = this.checked ? 'روشن' : 'خاموش';
    log('argo', 'Auto Sync ' + (this.checked ? 'روشن شد.' : 'خاموش شد.'), 'dim');
    el.sync.disabled = S.busy || isInSync() || this.checked;
  });
  el.selfHeal.addEventListener('change', function () {
    el.shState.textContent = this.checked ? 'روشن' : 'خاموش';
    log('argo', this.checked ? 'Self Heal روشن شد — تغییر دستی برگردانده می‌شود.'
                             : 'Self Heal خاموش شد — تغییر دستی می‌ماند.', 'dim');
  });

  el.drift.addEventListener('click', driftScale);
  el.driftImg.addEventListener('click', driftImage);
  el.kill.addEventListener('click', killPod);
  el.reset.addEventListener('click', function () { reset(false); });

  /* -------------------------------- شروع -------------------------------- */
  timers = [];
  reset(true);
  setInterval(pollTick, 100);
})();
