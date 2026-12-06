/* HarperHolistic: site behaviour (routing, daily draw, shuffle, reading, history, viewer) */
(function () {
  'use strict';

  /* Phone app (iOS / Android): the app opens this same site with ?app=1. In the app there is no
     buying (Apple and Google rules): people join on the website and simply sign in here. */
  var IS_APP = (function () {
    var on = /[?&]app=1\b/.test(location.search) || !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
    try { if (on) sessionStorage.setItem('hh:app', '1'); else on = sessionStorage.getItem('hh:app') === '1'; } catch (e) {}
    return on;
  })();
  if (IS_APP) document.documentElement.classList.add('is-app');
  function nativePlugin(name) {
    var C = window.Capacitor;
    if (!C) return null;
    return (C.Plugins && C.Plugins[name]) || (C.registerPlugin ? C.registerPlugin(name) : null);
  }

  /* Card decks. Each deck page is the same dashboard, filled from its own deck file.
     The key is the page's address: #dashboard and #earth-magick. */
  var BOUNDARIES = window.HH_DECK;
  BOUNDARIES.id = BOUNDARIES.id || 'boundaries';
  BOUNDARIES.ratio = BOUNDARIES.ratio || [4, 5];
  BOUNDARIES.hasGuidebook = true;
  var DECKS = { dashboard: BOUNDARIES };
  if (window.HH_EARTH_DECK) DECKS['earth-magick'] = window.HH_EARTH_DECK;
  if (window.HH_CANCER_DECK) DECKS['cancer-care'] = window.HH_CANCER_DECK;
  Object.keys(DECKS).forEach(function (route) {
    var d = DECKS[route];
    d.route = route;
    d.ratio = d.ratio || [4, 5];
    d.cards.forEach(function (c) { c.deck = d; });
  });
  var DECK = BOUNDARIES;   // the deck on screen
  function applyRatio(el, deck) {
    var r = deck.ratio;
    el.style.setProperty('--ar', r[0] + ' / ' + r[1]);
    el.style.setProperty('--arw', String(r[0] / r[1]));
    el.style.setProperty('--arh', String(r[1] / r[0]));
  }
  var SITE = window.HH_SITE;
  var Auth = window.HHAuth;
  var store = Auth.store;

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var reduceMotion = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  /* ---------------- dates ---------------- */
  function pad(n) { return String(n).padStart(2, '0'); }
  function dayKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  /* A "card day" starts at 5am on the member's own clock (their phone's or computer's
     time zone). Before 5am it is still the previous card day. */
  var DAY_START_HOUR = 5;
  function cardDay(now) {
    var d = new Date((now || new Date()).getTime() - DAY_START_HOUR * 3600e3);
    d.setHours(12, 0, 0, 0);
    return d;
  }
  function daysAgo(n) { var d = cardDay(); d.setDate(d.getDate() - n); return d; }
  function nextCardTime() {
    var d = new Date(); var t = new Date(d); t.setHours(DAY_START_HOUR, 0, 0, 0);
    if (t <= d) t.setDate(t.getDate() + 1);
    return t;
  }
  function dayIndex(d) { return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); }
  function longDate(d) { return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }); }

  /* ---------------- helpers ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function cardByNumber(n) { for (var i = 0; i < DECK.cards.length; i++) if (DECK.cards[i].n === n) return DECK.cards[i]; return null; }
  function randomInt(max) {
    try { var a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % max; } catch (e) { return Math.floor(Math.random() * max); }
  }
  function cardLabel(card) { return 'Card ' + card.n + (card.title || card.message ? ': ' + (card.title || card.message) : ''); }
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function paras(list) { return (list || []).map(function (p) { return '<p>' + esc(p) + '</p>'; }).join(''); }

  /* A card face: the artwork if there is an image, otherwise the message set in the deck's frame. */
  function renderFace(card, lazy) {
    if (card.image) {
      var img = new Image();
      // Small pictures (full deck, Weekly Reflections, journal) use a light thumbnail; the full card opens full size.
      img.src = lazy ? card.image.replace(/^images\//, 'images/sm/') : card.image;
      if (lazy) img.onerror = function () { img.onerror = null; img.src = card.image; };
      img.alt = cardLabel(card);
      img.className = 'face-img';
      img.decoding = 'async';
      img.draggable = false;
      if (lazy) img.loading = 'lazy';
      return img;
    }
    var el = document.createElement('div');
    el.className = 'face-text';
    el.style.backgroundImage = 'url("' + card.deck.blankFrame + '")';
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', cardLabel(card));
    el.innerHTML =
      '<span class="ft-num">' + card.n + '</span>' +
      (card.message
        ? '<span class="ft-msg' + (card.message.length > 95 ? ' is-long' : '') + '">' + esc(card.message) + '</span>'
        : '<span class="ft-msg is-empty">Card message to be added</span>') +
      '<span class="ft-sec">' + esc(card.section || card.deck.name) + '</span>';
    return el;
  }


  /* ---------------- full-screen viewer ---------------- */
  var lb = $('#lightbox'), lbCard = $('#lbCard'), lastFocus = null;

  function openViewer(card) {
    lastFocus = document.activeElement;
    lbCard.innerHTML = '';
    lbCard.style.transform = '';
    applyRatio(lb, card.deck);
    lbCard.appendChild(renderFace(card));
    lb.hidden = false;
    document.body.classList.add('lb-open');
    // Real full screen where the phone allows it (Android, desktop). iPhone uses the overlay.
    try { if (lb.requestFullscreen) lb.requestFullscreen({ navigationUI: 'hide' }).catch(function () {}); } catch (e) {}
    $('#lbClose').focus({ preventScroll: true });
  }
  function closeViewer() {
    if (lb.hidden) return;
    lb.hidden = true;
    document.body.classList.remove('lb-open');
    try { if (document.fullscreenElement) document.exitFullscreen().catch(function () {}); } catch (e) {}
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }
  (function wireViewer() {
    var startY = null, dy = 0;
    lb.addEventListener('pointerdown', function (e) { startY = e.clientY; dy = 0; });
    lb.addEventListener('pointermove', function (e) {
      if (startY === null) return;
      dy = Math.max(0, e.clientY - startY);
      lbCard.style.transform = 'translateY(' + dy + 'px)';
      lbCard.style.opacity = String(1 - Math.min(dy / 400, .6));
    });
    lb.addEventListener('pointerup', function () {
      if (startY === null) return;
      startY = null;
      lbCard.style.opacity = '';
      if (dy > 90 || dy < 8) closeViewer(); // swipe down, or a simple tap
      else lbCard.style.transform = '';
    });
    lb.addEventListener('pointercancel', function () { startY = null; lbCard.style.transform = ''; lbCard.style.opacity = ''; });
    $('#lbClose').addEventListener('click', function (e) { e.stopPropagation(); closeViewer(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeViewer(); });
    document.addEventListener('fullscreenchange', function () { if (!document.fullscreenElement && !lb.hidden) closeViewer(); });
  })();

  /* ---------------- home ---------------- */
  /* ---------------- homepage: shuffle the deck (visitors) ----------------
     Each deck image on the homepage has a "Shuffle the deck" button. Visitors can
     shuffle each deck 4 times; after the 4th card, "Would you like to join?" opens. */
  var TRY_LIMIT = 4;
  function tryKey(route) { return 'hh:free-shuffles:' + route; }
  function triesUsed(route) { var n = parseInt(store.get(tryKey(route)) || '0', 10); return isNaN(n) ? 0 : n; }
  var JOIN_PROMPT_TEXT = {
    dashboard: 'Join to receive the full 44 card deck, guidebook, journal & weekly reflection.',
    'cancer-care': 'Join to receive the full card deck.',
    'earth-magick': 'Join to receive the full card deck.'
  };
  function openJoinPrompt(route) {
    var jp = $('#joinPrompt'); if (!jp || document.body.classList.contains('is-member')) return;
    $('#joinPromptText').textContent = JOIN_PROMPT_TEXT[route] || JOIN_PROMPT_TEXT.dashboard;
    jp.hidden = false;
    setTimeout(function () { $('#joinPromptGo').focus(); }, 50);
  }
  function closeJoinPrompt() { var jp = $('#joinPrompt'); if (jp) jp.hidden = true; }
  function makeTry(root) {
    var route = root.getAttribute('data-try-deck'), deck = DECKS[route];
    if (!deck) return;
    var FANN = 5, picking = false;
    var cards = deck.cards.filter(function (c) { return c.image; });
    var cover = root.querySelector('.try-cover');
    var stageEl = document.createElement('div'); stageEl.className = 'try-stage'; stageEl.hidden = true;
    var result = document.createElement('div'); result.className = 'try-result'; result.hidden = true;
    result.innerHTML = '<div class="try-face"></div><div class="try-words"><p class="try-title"></p><p class="try-msg"></p><p class="try-aff"></p></div>';
    var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'hp-btn try-btn'; btn.textContent = 'Shuffle the deck';
    root.appendChild(stageEl); root.appendChild(result); root.appendChild(btn);
    applyRatio(root, deck);

    function stack() {
      stageEl.innerHTML = '';
      stageEl.classList.remove('is-fanned');
      for (var i = 0; i < FANN; i++) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'try-card'; b.tabIndex = -1; b.disabled = true;
        b.setAttribute('aria-label', 'Choose card ' + (i + 1) + ' of ' + FANN);
        b.innerHTML = '<img src="' + deck.back.replace('images/', 'images/thumbs/') + '" alt="" draggable="false">';
        b.style.setProperty('--i', i);
        stageEl.appendChild(b);
      }
    }
    function shuffle() {
      if (picking) return;
      if (triesUsed(route) >= TRY_LIMIT) { openJoinPrompt(route); return; }
      store.set(tryKey(route), String(triesUsed(route) + 1));
      if (cover) cover.hidden = true;
      result.hidden = true;
      stack();
      stageEl.hidden = false;
      btn.disabled = true;
      stageEl.classList.add('is-shuffling');
      setTimeout(function () {
        stageEl.classList.remove('is-shuffling');
        stageEl.classList.add('is-fanned');
        btn.disabled = false; btn.textContent = 'Choose a card';
        stageEl.querySelectorAll('.try-card').forEach(function (b) {
          b.disabled = false; b.tabIndex = 0;
          b.addEventListener('click', function () { choose(b); }, { once: true });
        });
      }, reduceMotion ? 50 : 1400);
    }
    function choose(b) {
      if (picking) return;
      picking = true;
      var card = cards[randomInt(cards.length)];
      var pre = new Image(); pre.src = card.image;   // start loading while the card lifts
      stageEl.querySelectorAll('.try-card').forEach(function (x) { x.disabled = true; if (x !== b) x.classList.add('is-gone'); });
      b.classList.add('is-chosen');
      setTimeout(function () {
        var face = result.querySelector('.try-face'); face.innerHTML = ''; face.appendChild(renderFace(card));
        face.onclick = function () { openViewer(card); };
        var aff = (card.booklet && card.booklet.affirmation) || card.affirmation || '';
        result.querySelector('.try-title').textContent = card.title || '';
        // decks with an "I am" affirmation show that instead of repeating the card's own words
        result.querySelector('.try-msg').textContent = card.affirmation ? '' : (card.message || '').replace(/\n/g, ' ');
        result.querySelector('.try-aff').textContent = aff ? '“' + aff + '”' : '';
        stageEl.hidden = true; stageEl.innerHTML = '';
        result.hidden = false;
        picking = false;
        btn.textContent = 'Shuffle the deck';
        if (triesUsed(route) >= TRY_LIMIT) {
          btn.textContent = 'Join';
          setTimeout(function () { openJoinPrompt(route); }, reduceMotion ? 300 : 2200);
        }
      }, reduceMotion ? 50 : 700);
    }
    btn.addEventListener('click', function () {
      // Cards fanned out: the button chooses one for them (the middle card).
      if (stageEl.classList.contains('is-fanned') && !picking) {
        var mid = stageEl.querySelectorAll('.try-card')[Math.floor(FANN / 2)];
        if (mid) { choose(mid); return; }
      }
      if (triesUsed(route) >= TRY_LIMIT && !picking) { openJoinPrompt(route); return; }
      shuffle();
    });
    // Tapping the deck shuffles it.
    function tapDeck() {
      if (document.body.classList.contains('is-member') || picking || stageEl.classList.contains('is-shuffling') || stageEl.classList.contains('is-fanned')) return;
      if (triesUsed(route) >= TRY_LIMIT) { openJoinPrompt(route); return; }
      shuffle();
    }
    if (cover) { cover.addEventListener('click', tapDeck); cover.classList.add('try-tappable'); }
    if (triesUsed(route) >= TRY_LIMIT) btn.textContent = 'Join';
  }
  function initTry() {
    document.querySelectorAll('[data-try-deck]').forEach(makeTry);
    var jp = $('#joinPrompt');
    if (jp) {
      $('#joinPromptClose').addEventListener('click', closeJoinPrompt);
      $('#joinPromptGo').addEventListener('click', function () { closeJoinPrompt(); setTab('join'); });
      jp.addEventListener('click', function (e) { if (e.target === jp) closeJoinPrompt(); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !jp.hidden) closeJoinPrompt(); });
    }
  }

  /* ---------------- homepage: swipe between the three decks ---------------- */
  function initDeckCarousel() {
    var track = $('#deckCarousel'); if (!track) return;
    var band = $('#hp-decks');
    var slides = Array.prototype.slice.call(track.querySelectorAll('.deck-slide'));
    var tabs = Array.prototype.slice.call(document.querySelectorAll('.deck-tab'));
    var dots = Array.prototype.slice.call(document.querySelectorAll('.deck-dots span'));
    var THEMES = ['', 'deck-on-cancer', 'deck-on-earth'];
    var current = -1;
    function show(i) {
      if (i === current) return;
      current = i;
      tabs.forEach(function (t, j) { t.setAttribute('aria-selected', String(j === i)); });
      dots.forEach(function (d, j) { d.classList.toggle('is-on', j === i); });
      slides.forEach(function (s, j) { s.setAttribute('aria-hidden', String(j !== i)); s.inert = j !== i; });
      THEMES.forEach(function (c) { if (c) band.classList.remove(c); });
      if (THEMES[i]) band.classList.add(THEMES[i]);
    }
    function goTo(i) {
      i = (i + slides.length) % slides.length;
      track.scrollTo({ left: i * track.clientWidth, behavior: reduceMotion ? 'auto' : 'smooth' });
      show(i);
    }
    var t = null;
    track.addEventListener('scroll', function () {
      clearTimeout(t);
      t = setTimeout(function () { show(Math.round(track.scrollLeft / Math.max(1, track.clientWidth))); }, 60);
    }, { passive: true });
    tabs.forEach(function (tab, i) { tab.addEventListener('click', function () { goTo(i); }); });
    $('.deck-prev').addEventListener('click', function () { goTo(current - 1); });
    $('.deck-next').addEventListener('click', function () { goTo(current + 1); });
    window.addEventListener('resize', function () { track.scrollLeft = current * track.clientWidth; });
    show(0);
  }

  function initHome() {
    initTry();
    initDeckCarousel();
    var row = $('#showcase');
    if (row) row.innerHTML = '';
    if (row) BOUNDARIES.cards.filter(function (c) { return c.image; }).slice(0, 4).forEach(function (card) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'thumb-btn';
      b.setAttribute('aria-label', 'Enlarge ' + cardLabel(card));
      b.appendChild(renderFace(card));
      b.addEventListener('click', function () { openViewer(card); });
      row.appendChild(b);
    });
    $('#about').innerHTML = paras(SITE.about);
    if ($('#aboutStory')) $('#aboutStory').innerHTML = paras(SITE.aboutStory || []);
    // Homepage video: plays silently on a loop; the button turns sound on and off.
    var vid = $('#hpVideo'), snd = $('#hpSound');
    // The video file (3 MB) is fetched only when it is about to come into view, so the page loads fast on phones.
    if (vid && vid.dataset.src) {
      var loadVideo = function () {
        if (vid.getAttribute('src')) return;
        vid.src = vid.dataset.src; vid.load();
        if (!reduceMotion) { var pr = vid.play(); if (pr && pr.catch) pr.catch(function () {}); }
      };
      if ('IntersectionObserver' in window) {
        var vo = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { loadVideo(); vo.disconnect(); } }, { rootMargin: '500px' });
        vo.observe(vid);
      } else loadVideo();
    }
    if (vid && snd) {
      if (reduceMotion) { vid.removeAttribute('autoplay'); vid.pause(); vid.controls = true; }
      snd.addEventListener('click', function () {
        vid.muted = !vid.muted;
        if (!vid.muted) { vid.currentTime = 0; var pr = vid.play(); if (pr && pr.catch) pr.catch(function () {}); }
        snd.setAttribute('aria-pressed', String(!vid.muted));
        snd.setAttribute('aria-label', vid.muted ? 'Turn sound on' : 'Turn sound off');
      });
    }
    // Share the card video to Instagram, Facebook, TikTok, WhatsApp... through the phone's share menu.
    var shareBtn = $('#shareVideo'), shareNote = $('#shareNote');
    if (shareBtn) shareBtn.addEventListener('click', function () {
      var url = 'media/harperholistic-share.mp4', name = 'HarperHolistic-cards.mp4';
      var text = 'Which card resonates with you today? Healing Inspiration Cards by Gillian Harper @harper.holistic www.harperholistic.xyz';
      var note = function (t) { shareNote.textContent = t; };
      var saveFile = function (blob) {
        try {
          var href = blob ? URL.createObjectURL(blob) : url;
          var a = document.createElement('a'); a.href = href; a.download = name;
          document.body.appendChild(a); a.click(); a.remove();
          if (blob) setTimeout(function () { URL.revokeObjectURL(href); }, 4000);
          note('Video saved. Open Instagram, Facebook or TikTok and choose it from your photos or files. Tag @harper.holistic.');
        } catch (err) { note('Your browser blocked the download. Press and hold the video to save it instead.'); }
      };
      shareBtn.disabled = true; note('Getting the video ready…');
      fetch(url).then(function (r) { if (!r.ok) throw new Error(); return r.blob(); }).then(function (blob) {
        shareBtn.disabled = false;
        var file = null;
        try { file = new File([blob], name, { type: 'video/mp4' }); } catch (e) {}
        if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
          note('');
          return navigator.share({ files: [file], title: 'HarperHolistic', text: text })
            .then(function () { note('Thank you for sharing \u2661'); })
            .catch(function (err) { if (!err || err.name !== 'AbortError') saveFile(blob); });
        }
        saveFile(blob);
      }).catch(function () { shareBtn.disabled = false; saveFile(null); });
    });

    // Quotes band: Gillian's own words, one at a time.
    var quotes = ['Your voice does not belong to those who told you to stay silent.', 'Boundaries are the clearest expression of Love you hold for yourself.',
      'Please take what resonates and leave what does not.', 'It’s never one incident that makes you say No more! It happens after years of “keeping the peace”.',
      'These cards are for the days when your healing journey feels heavy. Keep going! You’ve got this x'].filter(Boolean);
    var qi = 0, qEl = $('#hpQuote');
    var showQ = function () { qEl.textContent = '“' + quotes[qi] + '”'; };
    if (qEl) {
      showQ();
      $('#hpPrev').addEventListener('click', function () { qi = (qi + quotes.length - 1) % quotes.length; showQ(); });
      $('#hpNext').addEventListener('click', function () { qi = (qi + 1) % quotes.length; showQ(); });
    }
    if ($('#aboutSignoff')) $('#aboutSignoff').textContent = SITE.aboutSignoff || '';
    if ($('#tagline')) $('#tagline').textContent = SITE.tagline ? '“' + SITE.tagline + '”' : '';
    document.querySelectorAll('a[href="#hp-decks"]').forEach(function (a) { a.addEventListener('click', function (e) { e.preventDefault(); $('#hp-decks').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' }); }); });
    var c = SITE.connect || {};
    $('#connectText').textContent = c.text || '';
    var ig = $('#igLink');
    $('#igText').textContent = 'Instagram @' + c.instagram;
    ig.href = 'https://www.instagram.com/' + encodeURIComponent(c.instagram) + '/';
    var tt = $('#ttLink');
    if (tt && c.tiktok) { $('#ttText').textContent = 'TikTok @' + c.tiktok; tt.href = 'https://www.tiktok.com/@' + encodeURIComponent(c.tiktok); } else if (tt) tt.hidden = true;
    $('#emailText').textContent = c.email || '';
    $('#copyEmail').addEventListener('click', function () {
      var btn = this;
      var done = function () { btn.textContent = 'Copied'; setTimeout(function () { btn.textContent = 'Copy'; }, 1800); };
      var fallback = function () { var r = document.createRange(); r.selectNodeContents($('#emailText')); var sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); };
      try { navigator.clipboard.writeText(c.email).then(done, fallback); } catch (e) { fallback(); }
    });
  }

  /* ---------------- join / sign in ---------------- */
  function setTab(which) {
    var join = which !== 'signin';
    $('#tab-join').setAttribute('aria-selected', String(join));
    $('#tab-signin').setAttribute('aria-selected', String(!join));
    $('#joinForm').hidden = !join;
    $('#signinForm').hidden = join;
  }
  function money(n) { return 'US$' + (Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, ''); }

  var PAY_NOTE = '';
  function initAuthForms() {
    PAY_NOTE = $('#joinPayNote').textContent;
    $('#tab-join').addEventListener('click', function () { setTab('join'); });
    $('#tab-signin').addEventListener('click', function () { setTab('signin'); });
    document.querySelectorAll('[data-tab]').forEach(function (a) {
      a.addEventListener('click', function () {
        setTab(a.getAttribute('data-tab'));
        var plan = a.getAttribute('data-plan');
        if (plan && $('#plan-' + plan)) $('#plan-' + plan).checked = true;
        syncYearly();
      });
    });
    // Giving back: US$5 from every yearly membership goes to charity (amount set in content/site.js).
    var G = SITE.giving || {};
    var causeText = G.charity ? G.cause + ' (' + G.charity + ')' : (G.cause || 'cancer research');
    document.querySelectorAll('[data-give-cause]').forEach(function (el) { el.textContent = causeText; });
    document.querySelectorAll('[data-give-amount]').forEach(function (el) { el.textContent = G.amount || 5; });
    // Yearly membership: a donation goes to charity. Monthly: no donation.
    function syncYearly() {
      var yearly = (($('#joinForm').querySelector('input[name="plan"]:checked') || {}).value) === 'all-yearly';
      $('#giveAuto').hidden = !yearly;
    }
    document.querySelectorAll('#joinForm input[name="plan"]').forEach(function (r) { r.addEventListener('change', syncYearly); });
    syncYearly();
    // Monthly Newsletter links: open the latest newsletter PDF (set in content/site.js), or say coming soon.
    document.querySelectorAll('[data-newsletter]').forEach(function (a) {
      if (SITE.newsletterPdf) { a.href = SITE.newsletterPdf; return; }
      a.removeAttribute('target'); a.href = '#';
      a.querySelector('span').textContent = 'Monthly Newsletter (coming soon)';
      a.addEventListener('click', function (e) { e.preventDefault(); });
    });
    // Cancer Care Cards on their own (one-off) shows once its Memberstack plan is set in content/site.js.
    var cc = (SITE.memberstack && SITE.memberstack.plans || {})['cancer-care'] || {};
    document.querySelectorAll('[data-cancer-only]').forEach(function (el) { el.hidden = !cc.priceId; });
    if (cc.price) document.querySelectorAll('[data-cancer-price]').forEach(function (el) { el.textContent = cc.price; });
    // Members with Cancer Care Cards only can join all decks from the deck page.
    document.querySelectorAll('[data-upgrade]').forEach(function (b) {
      b.addEventListener('click', function () {
        b.disabled = true;
        Auth.checkout(b.getAttribute('data-upgrade'), { success: '#dashboard', cancel: location.hash || '#cancer-care' })
          .catch(function (err) { b.disabled = false; alert(err.message); });
      });
    });

    $('#joinForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target, btn = f.querySelector('button[type="submit"]');
      $('#joinError').textContent = '';
      var plan = (f.querySelector('input[name="plan"]:checked') || {}).value;
      var newsletter = !!(f.newsletter && f.newsletter.checked);
      var give = plan === 'all-yearly';
      var already = Auth.current();   // signed up before but has not paid yet
      if (!already && f.password.value !== f.password2.value) { $('#joinError').textContent = 'The two passwords do not match. Please type them again.'; return; }
      btn.disabled = true;
      $('#joinPayNote').textContent = already ? 'Opening secure checkout…' : 'Creating your account…';
      (already ? Promise.resolve(already) : Auth.signUp(f.name.value, f.email.value, f.password.value, plan, f.keep.checked))
        .then(function (u) {
          store.set('hh:plan-choice:' + u.email, plan);
          Auth.setNewsletter(newsletter);
          Auth.setGiveBack(give);
          $('#joinPayNote').textContent = 'Taking you to secure checkout with Stripe…';
          // Stripe checkout (through Memberstack); afterwards Stripe brings them back to their cards.
          return Auth.checkout(plan, { success: '#home-deck' });
        })
        .catch(function (err) {
          btn.disabled = false;
          $('#joinPayNote').textContent = PAY_NOTE;
          $('#joinError').textContent = err.message;
          if (Auth.current()) route();   // the account was made: show the "finish joining" form
        });
    });
    $('#signinForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target, btn = f.querySelector('button[type="submit"]');
      $('#signinError').textContent = '';
      btn.disabled = true;
      Auth.signIn(f.email.value, f.password.value, f.keep.checked)
        .then(function () { f.reset(); go(homeDeck()); })
        .catch(function (err) { $('#signinError').textContent = err.message; })
        .then(function () { btn.disabled = false; });
    });

    // Forgotten password: Memberstack emails a code.
    $('#forgotLink').addEventListener('click', function () {
      var em = $('#signinEmail').value.trim();
      $('#signinError').textContent = '';
      if (!em) { $('#signinError').textContent = 'Type your email above first, then tap "Forgot your password?" again.'; $('#signinEmail').focus(); return; }
      Auth.sendReset(em).then(function () {
        $('#resetBox').hidden = false;
        $('#resetMsg').textContent = 'We have emailed a code to ' + em + '. Enter it below with your new password.';
        $('#resetCode').focus();
      }).catch(function (err) { $('#signinError').textContent = err.message; });
    });
    $('#resetBtn').addEventListener('click', function () {
      $('#resetError').textContent = '';
      Auth.resetPassword($('#resetCode').value, $('#resetPass').value).then(function () {
        $('#resetBox').hidden = true; $('#resetCode').value = ''; $('#resetPass').value = '';
        $('#signinError').textContent = '';
        $('#signinPass').value = ''; $('#signinPass').focus();
        $('#resetDone').hidden = false;
      }).catch(function (err) { $('#resetError').textContent = err.message; });
    });

    document.querySelectorAll('[data-billing]').forEach(function (b) {
      b.addEventListener('click', function () {
        b.disabled = true;
        Auth.manageBilling().catch(function (err) { b.disabled = false; alert(err.message); });
      });
    });
    $('#signOutBtn').addEventListener('click', function () { Auth.signOut().then(function () { go('home'); }); document.body.classList.remove('is-member'); });
  }

  /* ---------------- draws (one card per day, per member) ---------------- */
  // Each deck keeps its own daily card and history.
  function drawsKey(email) { return DECK.id === 'boundaries' ? 'hh:draws:' + email : 'hh:draws:' + DECK.id + ':' + email; }
  // draws: { "2026-11-17": [12, 30], ... } every card chosen that day, in order
  function getDraws(email) {
    var raw = store.getJSON(drawsKey(email), {}), out = {};
    Object.keys(raw).forEach(function (k) { out[k] = [].concat(raw[k]).filter(Boolean); });
    return out;
  }
  function saveDraw(email, date, n) {
    var draws = getDraws(email), key = dayKey(date);
    (draws[key] = draws[key] || []).push(n);
    var cutoff = dayKey(daysAgo(60));
    Object.keys(draws).forEach(function (k) { if (k < cutoff) delete draws[k]; });
    store.setJSON(drawsKey(email), draws);
  }
  function pickCardFor(email) {
    var draws = getDraws(email), recent = {};
    for (var i = 0; i <= 6; i++) (draws[dayKey(daysAgo(i))] || []).forEach(function (n) { recent[n] = true; });
    var pool = DECK.cards.filter(function (c) { return !recent[c.n]; });
    if (!pool.length) pool = DECK.cards;
    return pool[randomInt(pool.length)];
  }
  function cardsOn(date) {
    return (getDraws(user.email)[dayKey(date)] || []).map(cardByNumber).filter(Boolean);
  }

  /* ---------------- dashboard ---------------- */
  var user = null;
  var selected = null; // { card, date } being shown in the reading panel
  var busy = false;


  function initDashboard(deck) {
    user = Auth.current();
    if (!user) return;
    if (busy && deck !== DECK) busy = false;
    DECK = deck || BOUNDARIES;
    // Momma’s Earth Magick and Cancer Care Cards: no journal, notes or Weekly Reflections.
    document.body.classList.toggle('deck-simple', DECK !== BOUNDARIES);
    document.body.classList.toggle('deck-earth', DECK.route === 'earth-magick');
    document.body.classList.toggle('deck-cancer', DECK.route === 'cancer-care');
    if (user.trial) boundariesMode = 'work';   // Inner Play opens when the paid membership starts
    mode = isSimpleDeck() ? 'play' : boundariesMode;
    applyModeUI();
    var today = new Date();
    $('#dashGreeting').textContent = 'Greetings beautiful soul!';
    applyRatio($('[data-view="dashboard"]'), DECK);
    document.querySelectorAll('.deck-switch a').forEach(function (a) {
      if (a.getAttribute('href') === '#' + DECK.route) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    $('#libSub').textContent = DECK.hasGuidebook
      ? 'Tap a card to read its message in the guidebook.'
      : 'Tap a card to read Gillian’s words for it.';
    $('#guidebookSection').hidden = !DECK.hasGuidebook;
    if (DECK.hasGuidebook) renderBookletSection();
    applyTrial();
    renderAffirmation();
    renderBonus();
    initJournal();
    renderDeckGrid();
    showToday(false);
  }

  /* 7-day free trial: the daily card (one per deck per day) and the journal are open; the full deck,
     the guidebook and Inner Play (unlimited shuffles) unlock when the paid membership begins. */
  function trialEndText(u) {
    return u && u.trialEnds ? u.trialEnds.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }) : '';
  }
  function applyTrial() {
    var on = !!(user && user.trial), end = trialEndText(user);
    document.body.classList.toggle('is-trial', on);
    $('#trialNote').hidden = !on;
    $('#trialLock').hidden = !on;
    if (!on) return;
    $('#trialText').textContent = 'Your daily card and journal are open now. The full decks, the guidebook and Inner Play unlock when your membership begins' +
      (end ? ' on ' + end + '.' : ' at the end of your trial.') + ' You can cancel any time before then.';
    $('#trialLockText').textContent = 'All ' + DECK.cards.length + ' cards of ' + DECK.name + ' open up' + (end ? ' on ' + end : ' when your trial ends') +
      '. Until then, choose your card each day and see where it takes you.';
  }
  // Trial on Momma’s Earth Magick and Cancer Care Cards: one card a day per deck (saved to the account).
  function trialPullKey() { return 'hh:trialpull:' + DECK.id + ':' + user.email; }
  function trialPullToday() {
    if (!user || !user.trial || !isSimpleDeck()) return null;
    var p = store.getJSON(trialPullKey(), null);
    if (!p || p.day !== dayKey(cardDay())) return null;
    return DECK.cards.filter(function (c) { return c.n === p.n; })[0] || null;
  }

  // One card per card day: the first card chosen is the day's card.
  function todaysCard() {
    var list = cardsOn(cardDay());
    return list.length ? list[0] : null;
  }

  /* Decide what "today" looks like: the deck ready to shuffle, or today's reading. */
  /* Inner Work: the card of the day, saved to the journal and Weekly Reflections.
     Inner Play: shuffle and pull as many cards as you like; nothing is saved. */
  var mode = 'work', boundariesMode = 'work';
  var PLAY_BTN = document.getElementById('playAgainBtn');   // moved under the message on each Inner Play card
  // Momma’s Earth Magick and Cancer Care Cards have no Inner Work / Inner Play tabs:
  // members shuffle and pull as many cards as they like (nothing is saved).
  var SIMPLE_DECK_TEXT = {
    'earth-magick': { title: 'Choose your card', intro: 'Breathe slowly, shuffle the deck and tap the card that calls to you. Sit with it, and say the affirmation out loud.' },
    'cancer-care': { title: 'Choose a message & text to your loved one experiencing cancer.', intro: 'Gentle words to brighten their day.' }
  };
  function isSimpleDeck() { return DECK !== BOUNDARIES; }
  function applyModeUI() {
    var simple = isSimpleDeck(), m = mode;
    document.body.classList.toggle('mode-play', !simple && m === 'play');   // Inner Play hides the journal, notes, reflections and full deck
    $('#modeWork').setAttribute('aria-selected', String(m === 'work'));
    $('#modePlay').setAttribute('aria-selected', String(m === 'play'));
    var t = SIMPLE_DECK_TEXT[DECK.route] || { title: 'Your card', intro: '' };
    $('#drawTitle').textContent = simple ? t.title : m === 'play' ? 'Inner Play' : 'Your card for today';
    // Boundaries' Inner Work page shows no heading here (kept for screen readers only).
    $('#drawTitle').classList.toggle('sr', !simple && m === 'work');
    $('#simpleIntro').textContent = simple ? t.intro : '';
    $('#simpleIntro').hidden = !simple;
    $('#playIntro').hidden = simple || m !== 'play';
    $('#workSteps').hidden = simple || m === 'play';
  }
  function setMode(m) {
    mode = boundariesMode = m;
    applyModeUI();
    busy = false;
    showToday(false);
  }
  function showPlay(scroll) {
    $('#reading').hidden = true;
    $('#table').hidden = false;
    $('#drawIntro').hidden = false;
    $('#drawHint').textContent = '';
    buildDeck();
    if (scroll) $('#drawTitle').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  }
  function showPlayReading(card, scroll) {
    selected = null;
    shownCard = card; $('#shareMsg').textContent = '';
    if (user && user.trial && isSimpleDeck()) store.setJSON(trialPullKey(), { day: dayKey(cardDay()), n: card.n });
    $('#readingLabel').textContent = (isSimpleDeck() ? '' : 'Inner Play · ') + 'Card ' + card.n;
    $('#backToday').hidden = true;
    $('#againBox').hidden = true;
    $('#dayPulls').hidden = true;
    var holder = $('#readingCard');
    holder.innerHTML = '';
    holder.appendChild(renderFace(card));
    holder.setAttribute('aria-label', 'Enlarge ' + cardLabel(card));
    holder.onclick = function () { openViewer(card); };
    renderBookletEntry(card);
    PLAY_BTN.hidden = !!(user && user.trial);
    $('#dayJournal').hidden = true;
    $('#bookletEntry').appendChild(PLAY_BTN);
    var r = $('#reading');
    r.hidden = false;
    r.style.animation = 'none'; void r.offsetWidth; r.style.animation = '';
    if (scroll) r.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  }

  function showToday(scroll) {
    PLAY_BTN.hidden = true;
    if (mode === 'play') {
      renderHistory();
      var tp = trialPullToday();
      if (tp) { $('#table').hidden = true; showPlayReading(tp, scroll); return; }
      showPlay(scroll); return;
    }
    var card = todaysCard();
    if (card) {
      $('#table').hidden = true;
      // The three steps stay under "Your card for today"; only the shuffle button goes.
      $('#drawIntro').hidden = false;
      $('#shuffleBtn').hidden = true;
      $('#drawHint').textContent = '';
      showReading(card, cardDay(), scroll);
    } else {
      $('#reading').hidden = true;
      $('#table').hidden = false;
      $('#drawIntro').hidden = false;
      $('#drawHint').textContent = '';
      selected = null;
      buildDeck();
      if (scroll) $('#drawTitle').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    }
    renderHistory();
  }

  function showReading(card, date, scroll) {
    PLAY_BTN.hidden = true;
    shownCard = card; $('#shareMsg').textContent = '';
    var isToday = date && dayKey(date) === dayKey(cardDay());
    selected = { card: card, date: date };

    $('#readingLabel').textContent = isToday
      ? 'Today’s card, ' + longDate(date)
      : date ? 'Your card from ' + longDate(date) : 'From the deck, card ' + card.n;

    var hasToday = !!todaysCard();
    var back = $('#backToday');
    back.hidden = isToday;
    back.textContent = hasToday ? 'Back to today' : "Choose today's card";
    $('#againBox').hidden = !isToday;
    if (isToday) tickCountdown();

    // every card pulled on that day, to switch between
    var pulls = [];
    var dp = $('#dayPulls');
    dp.innerHTML = '';
    dp.hidden = pulls.length < 2;
    pulls.forEach(function (c, idx) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('aria-label', 'Card ' + (idx + 1) + ' pulled that day: ' + cardLabel(c));
      if (c.n === card.n) b.setAttribute('aria-current', 'true');
      b.appendChild(renderFace(c, true));
      b.addEventListener('click', function () { showReading(c, date, false); });
      dp.appendChild(b);
    });

    if (!isToday) $('#table').hidden = true;

    var holder = $('#readingCard');
    holder.innerHTML = '';
    holder.appendChild(renderFace(card));
    holder.setAttribute('aria-label', 'Enlarge ' + cardLabel(card));
    holder.onclick = function () { openViewer(card); };

    renderBookletEntry(card);
    // The journal button sits at the end of the guidebook message, below the affirmation.
    var jBtn = JOURNAL_BTN;
    $('#bookletEntry').appendChild(jBtn);
    jBtn.onclick = function () { journalForCard(card, date); };
    // The card they drew today is added to the journal automatically.
    if (isToday && !jEditing && typeof setJCard === 'function') { setJCard(card); $('#jfPrompt').textContent = JPROMPTS[0]; }

    var r = $('#reading');
    r.hidden = false;
    r.style.animation = 'none'; void r.offsetWidth; r.style.animation = '';
    renderHistory();
    renderJournal();
    if (scroll) r.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  }

  function renderBookletEntry(card) {
    if (card.words) return renderWordsEntry(card);
    var b = card.booklet || {};
    var html = '<div class="be-head"><p class="eyebrow">' + (card.section ? esc(card.section) + ', card ' : 'Card ') + card.n + '</p>';
    if (card.title) html += '<h3 class="be-title">' + esc(card.title) + '</h3>';
    if (card.message) html += '<p class="be-message">' + esc(card.message) + '</p>';
    html += '</div>';
    var any = false;
    if (b.meaning) { any = true; html += '<section class="be-section"><h4>What this means</h4><p>' + esc(b.meaning) + '</p></section>'; }
    if (b.looksLike) { any = true; html += '<section class="be-section"><h4>What this looks like</h4><p>' + esc(b.looksLike) + '</p></section>'; }
    if (b.affirmation) {
      any = true;
      html += '<section class="be-section be-aff"><h4>Affirmation</h4>' +
        (b.affirmationPrompt ? '<p class="be-prompt">' + esc(b.affirmationPrompt) + '</p>' : '') +
        '<p class="be-affirm">' + esc(b.affirmation) + '</p></section>';
    }
    if (!any) html += '<section class="be-section"><p class="muted">The guidebook message for this card will appear here soon.</p></section>';
    $('#bookletEntry').innerHTML = html;
  }

  // Momma’s Earth Magick: the card's affirmation, then Gillian's fuller words.
  function renderWordsEntry(card) {
    var html = '<div class="be-head"><p class="eyebrow">' + (card.section ? esc(card.section) + ', card ' : 'Card ') + card.n + '</p>' +
      '<h3 class="be-title">' + esc(card.title) + '</h3></div>' +
      '<section class="be-section be-aff"><h4>' + esc(card.deck.entryHeading || 'Affirmation') + '</h4>' +
      '<p class="be-prompt">' + esc(card.deck.entryPrompt || 'Say it out loud with intention:') + '</p>' +
      '<p class="be-affirm be-lines">' + esc(card.affirmation || card.message) + '</p>' +
      (card.deck.copyable ? '<button type="button" class="btn btn-gold btn-sm copy-msg">Copy message</button>' : '') +
      '</section>';
    if (card.words && card.words.length) {
      html += '<section class="be-section"><h4>Momma’s words</h4>' +
        card.words.map(function (w) { return '<p class="be-lines">' + esc(w) + '</p>'; }).join('') + '</section>';
    }
    $('#bookletEntry').innerHTML = html;
    var cb = $('#bookletEntry .copy-msg');
    if (cb) cb.addEventListener('click', function () {
      var text = (card.affirmation || card.message).replace(/\n/g, ' ');
      var done = function () { cb.textContent = 'Copied'; setTimeout(function () { cb.textContent = 'Copy message'; }, 1800); };
      var fallback = function () { var r = document.createRange(); r.selectNodeContents($('#bookletEntry .be-affirm')); var sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); };
      try { navigator.clipboard.writeText(text).then(done, fallback); } catch (e) { fallback(); }
    });
  }

  /* Weekly Reflections run in weeks that begin on the day the member drew their
     first card from this deck: day 1 is their first card, then a fresh week every 7 days. */
  function startKey(email) { return 'hh:start:' + DECK.id + ':' + email; }
  function parseDay(k) { var p = k.split('-'); return new Date(+p[0], +p[1] - 1, +p[2], 12); }
  function reflectionsStart(draws) {
    var saved = store.get(startKey(user.email));
    if (saved && /^\d{4}-\d{2}-\d{2}$/.test(saved)) return parseDay(saved);
    var keys = Object.keys(draws).filter(function (k) { return draws[k] && draws[k].length; }).sort();
    if (!keys.length) return cardDay();               // not started yet: the week begins today
    store.set(startKey(user.email), keys[0]);
    return parseDay(keys[0]);
  }
  function renderHistory() {
    var draws = getDraws(user.email);
    var ol = $('#history');
    ol.innerHTML = '';
    var today = cardDay(), start = reflectionsStart(draws);
    var daysIn = Math.max(0, Math.round((today - start) / 864e5));
    var weekStart = new Date(start); weekStart.setDate(start.getDate() + Math.floor(daysIn / 7) * 7);
    for (var i = 0; i < 7; i++) {
      (function (date, dayNo) {
        var key = dayKey(date), list = draws[key] || [], card = list.length ? cardByNumber(list[0]) : null;
        var offset = Math.round((today - date) / 864e5);   // 0 today, 1 yesterday, negative = still to come
        var li = document.createElement('li');
        li.className = 'hist-item' + (offset < 0 ? ' hist-future' : '');
        var label = offset === 0 ? 'Today' : offset === 1 ? 'Yesterday' : date.toLocaleDateString(undefined, { weekday: 'short' });
        var dayHtml = '<span class="hist-day"><b>' + esc(label) + '</b>' + esc(date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })) + '</span>';
        if (card) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'hist-card';
          if (selected && selected.date && dayKey(selected.date) === key) btn.classList.add('is-active');
          btn.setAttribute('aria-label', 'View your card from ' + longDate(date));
          btn.appendChild(renderFace(card, true));
          btn.addEventListener('click', function () { showReading(card, date, true); });
          li.appendChild(btn);
        } else {
          var empty = document.createElement('div');
          empty.className = 'hist-empty';
          empty.textContent = offset === 0 ? 'Waiting for you' : offset < 0 ? 'Day ' + dayNo : 'No card';
          li.appendChild(empty);
        }
        li.insertAdjacentHTML('beforeend', dayHtml);
        ol.appendChild(li);
      })(new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + i, 12), i + 1);
    }
  }

  function renderDeckGrid() {
    var wrap = $('#deckGrid');
    if (wrap.dataset.deck === DECK.id) return;
    wrap.dataset.deck = DECK.id;
    wrap.innerHTML = '';
    var sections = DECK.sections && DECK.sections.length ? DECK.sections : [{ name: '', intro: [] }];
    var numerals = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
    sections.forEach(function (sec, si) {
      var cards = DECK.cards.filter(function (c) { return !sec.name || c.section === sec.name; });
      if (!cards.length) return;
      var block = document.createElement('section');
      block.className = 'deck-section';
      block.innerHTML =
        '<h3 class="deck-sec-title">' + (sections.length > 1 ? '<span>' + numerals[si] + '.</span> ' : '') + esc(sec.name) + ' <small>' + cards.length + (cards.length === 1 ? ' card' : ' cards') + '</small></h3>' +
        (sec.intro && sec.intro.length ? '<details class="fold"><summary>About this section</summary><div class="prose">' + paras(sec.intro) + '</div></details>' : '');
      var grid = document.createElement('div');
      grid.className = 'deck-grid';
      cards.forEach(function (card) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'deck-tile';
        b.setAttribute('aria-label', 'Read ' + cardLabel(card));
        b.appendChild(renderFace(card, true));
        b.addEventListener('click', function () { showReading(card, null, true); });
        grid.appendChild(b);
      });
      block.appendChild(grid);
      wrap.appendChild(block);
    });
  }

  function renderBookletSection() {
    $('#bookletIntro').innerHTML = paras(SITE.introduction);
    var h = SITE.howToUse || {};
    $('#howTo').innerHTML = '<p>' + esc(h.intro || '') + '</p><ul class="steps">' +
      (h.steps || []).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul><p>' + esc(h.outro || '') + '</p>';
    $('#bookletLink').href = SITE.bookletPdf || '#';
  }

  /* ---------------- My Journal ----------------
     PREVIEW: entries are saved in this browser for this member.
     LIVE: save them to the membership service so they follow the member to every device. */
  var JPROMPTS = [
    'What did today’s card stir up in you?',
    'Where in your life does this message apply right now?',
    'What boundary would you like to practise this week?',
    'What are you ready to let go of?',
    'What did your body tell you today?',
    'What truth have you been holding back?',
    'What would you say to your younger self today?',
    'Who drains your energy, and who restores it?',
    'What does peace look like for you right now?'
  ];
  var jEditing = null, jCard = null, jPromptIdx = 0, jWired = false;
  function jKey() { return 'hh:journal:' + user.email; }
  // The journal belongs to Boundaries are my Love Language: entries about Earth Magick or Cancer Care cards are left out.
  function jEntries() { return store.getJSON(jKey(), []).filter(function (e) { return !e.card || e.card.deck === BOUNDARIES.id; }); }
  function jSave(list) { store.setJSON(jKey(), list); }
  function findCard(deckId, n) {
    var d = null; Object.keys(DECKS).forEach(function (k) { if (DECKS[k].id === deckId) d = DECKS[k]; });
    if (!d) return null;
    for (var i = 0; i < d.cards.length; i++) if (d.cards[i].n === n) return d.cards[i];
    return null;
  }
  function entryDate(e) { return new Date(e.created).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); }
  function setJCard(card) {
    jCard = card ? { deck: card.deck.id, n: card.n } : null;
    $('#jfCard').hidden = !card;
    if (!card) return;
    var t = $('#jfThumb'); t.innerHTML = ''; t.appendChild(renderFace(card, true));
    $('#jfCardTitle').textContent = card.title || ('Card ' + card.n);
    $('#jfCardDeck').textContent = card.deck.name + ', card ' + card.n;
  }
  function showPrompt() { $('#jfPrompt').textContent = JPROMPTS[jPromptIdx % JPROMPTS.length]; }
  function resetJForm() {
    jEditing = null;
    $('#jfText').value = '';
    $('#jfSave').textContent = 'Save entry';
    $('#jfCancel').hidden = true;
    $('#jfError').textContent = '';
    $('#jfDate').textContent = longDate(new Date());
    var today = todaysCard();
    setJCard(today);
    jPromptIdx = dayIndex(new Date()) % JPROMPTS.length;
    showPrompt();
  }
  function journalForCard(card, date) {
    resetJForm();
    setJCard(card);
    $('#jfPrompt').textContent = JPROMPTS[0];
    $('#journal').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    setTimeout(function () { $('#jfText').focus({ preventScroll: true }); }, reduceMotion ? 0 : 500);
  }
  /* Journal entries are shown with their card: tap a card in Weekly Reflections (or today's
     card) and the entries written that day appear under its message. */
  function renderJournal() {
    var panel = $('#dayJournal');
    if (!panel) return;
    if (mode === 'play' || !selected || !selected.date) { panel.hidden = true; return; }
    var key = dayKey(selected.date), isToday = key === dayKey(cardDay());
    var shown = jEntries().filter(function (e) { return dayKey(cardDay(new Date(e.created))) === key && (!e.card || e.card.deck === BOUNDARIES.id); })
      .sort(function (a, b) { return a.created < b.created ? -1 : 1; });
    // Nothing written that day: no box at all.
    if (!shown.length) { $('#journalList').innerHTML = ''; panel.hidden = true; return; }
    panel.hidden = false;
    $('#dayJournalTitle').textContent = shown.length > 1 ? 'Your journal entries' : 'Your journal entry';
    var holder = $('#journalList');
    holder.innerHTML = '';
    shown.forEach(function (e) {
      var card = e.card ? findCard(e.card.deck, e.card.n) : null;
      var art = document.createElement('article');
      art.className = 'jentry';
      art.innerHTML =
        '<div class="je-head"><p class="eyebrow">' + esc(entryDate(e)) + (e.edited ? ' (edited)' : '') + '</p>' +
        (card ? '<p class="je-card">' + esc(card.title || ('Card ' + card.n)) + ' <small>· ' + esc(card.deck.name) + '</small></p>' : '') + '</div>' +
        (e.prompt ? '<p class="je-prompt">' + esc(e.prompt) + '</p>' : '') +
        '<p class="je-text">' + esc(e.text) + '</p>' +
        '<div class="je-actions"><button type="button" class="linkbtn" data-act="edit">Edit</button>' +
        '<button type="button" class="linkbtn" data-act="del">Delete</button>' +
        '<span class="je-confirm" hidden>Delete this entry? <button type="button" class="linkbtn danger" data-act="yes">Yes, delete</button> <button type="button" class="linkbtn" data-act="no">Keep it</button></span></div>';
      if (card) { var th = document.createElement('span'); th.className = 'je-thumb'; th.appendChild(renderFace(card, true)); art.insertBefore(th, art.firstChild); }
      art.addEventListener('click', function (ev) {
        var b = ev.target.closest('button[data-act]'); if (!b) return;
        var act = b.dataset.act, conf = art.querySelector('.je-confirm');
        if (act === 'del') conf.hidden = false;
        else if (act === 'no') conf.hidden = true;
        else if (act === 'yes') { jSave(jEntries().filter(function (x) { return x.id !== e.id; })); if (jEditing === e.id) resetJForm(); renderJournal(); }
        else if (act === 'edit') {
          jEditing = e.id;
          $('#jfText').value = e.text;
          $('#jfPrompt').textContent = e.prompt || '';
          $('#jfDate').textContent = 'Editing your entry from ' + entryDate(e);
          setJCard(card);
          $('#jfSave').textContent = 'Save changes';
          $('#jfCancel').hidden = false;
          $('#journalForm').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
          $('#jfText').focus({ preventScroll: true });
        }
      });
      holder.appendChild(art);
    });
  }
  function journalAsText() {
    var list = jEntries().slice().sort(function (a, b) { return a.created < b.created ? -1 : 1; });
    var out = 'My Journal · HarperHolistic\n' + (user.name ? user.name + '\n' : '') + '\n';
    list.forEach(function (e) {
      var card = e.card ? findCard(e.card.deck, e.card.n) : null;
      out += '────────────────────────\n' + entryDate(e) + '\n';
      if (card) out += 'Card: ' + (card.title || 'Card ' + card.n) + ' (' + card.deck.name + ', card ' + card.n + ')\n';
      if (e.prompt) out += 'Prompt: ' + e.prompt + '\n';
      out += '\n' + e.text + '\n\n';
    });
    return out;
  }
  function journalAsHTML(forPrint) {
    var list = jEntries().slice().sort(function (a, b) { return a.created < b.created ? -1 : 1; });
    var body = '<h1>My Journal</h1><p class="sub">HarperHolistic' + (user.name ? ' · ' + esc(user.name) : '') + ' · ' + list.length + (list.length === 1 ? ' entry' : ' entries') + '</p>';
    list.forEach(function (e) {
      var card = e.card ? findCard(e.card.deck, e.card.n) : null;
      body += '<div class="entry"><h2>' + esc(entryDate(e)) + '</h2>' +
        (card ? '<p class="card"><b>' + esc(card.title || 'Card ' + card.n) + '</b> · ' + esc(card.deck.name) + ', card ' + card.n + (card.message ? '<br><i>' + esc(card.message.replace(/\n/g, ' ')) + '</i>' : '') + '</p>' : '') +
        (e.prompt ? '<p class="prompt">' + esc(e.prompt) + '</p>' : '') +
        '<p class="text">' + esc(e.text).replace(/\n/g, '<br>') + '</p></div>';
    });
    if (forPrint) return body;
    return '<html><head><meta charset="utf-8"><title>My Journal</title><style>body{font-family:Georgia,serif;color:#2a1838;line-height:1.5}h1{color:#3f1659}h2{font-size:14pt;color:#3f1659;margin:18pt 0 4pt}.sub{color:#6f5a7c}.card{color:#4a1a6b}.prompt{color:#9c6f22;font-style:italic}.entry{border-top:1px solid #e3d2ea;padding-top:6pt}</style></head><body>' + body + '</body></html>';
  }
  function downloadFile(name, type, content) {
    try {
      var blob = new Blob(['﻿' + content], { type: type });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a'); a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    } catch (err) { $('#jfError').textContent = 'Your browser blocked the download. Try Print or save as PDF instead.'; }
  }
  function fileStamp() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function initJournal() {
    resetJForm();
    renderJournal();
    $('#jfConsentRow').hidden = store.get('hh:journal-consent:' + user.email) === '1';
    if (jWired) return;
    jWired = true;
    $('#journalForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var text = $('#jfText').value.trim();
      if (!text) { $('#jfError').textContent = 'Write a few words before saving.'; return; }
      var ck = 'hh:journal-consent:' + user.email;
      if (store.get(ck) !== '1') {
        if (!$('#jfConsent').checked) { $('#jfConsentRow').hidden = false; $('#jfError').textContent = 'Please tick the box above to save your first entry.'; return; }
        store.set(ck, '1'); $('#jfConsentRow').hidden = true;
      }
      var list = jEntries(), now = new Date().toISOString(), prompt = $('#jfPrompt').textContent;
      if (jEditing) {
        list.forEach(function (x) { if (x.id === jEditing) { x.text = text; x.prompt = prompt; x.card = jCard; x.edited = now; } });
      } else {
        list.push({ id: 'j' + Date.now().toString(36) + randomInt(1e6).toString(36), created: now, text: text, prompt: prompt, card: jCard });
      }
      jSave(list);
      var msg = jEditing ? 'Changes saved' : 'Entry saved';
      resetJForm(); renderJournal();
      $('#jfSaved').textContent = msg;
      setTimeout(function () { $('#jfSaved').textContent = ''; }, 2500);
    });
    $('#jfCancel').addEventListener('click', resetJForm);
    $('#jfUnlink').addEventListener('click', function () { setJCard(null); });
    $('#jfNewPrompt').addEventListener('click', function () { jPromptIdx++; showPrompt(); });
    var needEntries = function () {
      if (jEntries().length) return true;
      $('#jfError').textContent = 'Save your first entry, then you can download or print your journal.';
      return false;
    };
    $('#jDownloadDoc').addEventListener('click', function () { if (needEntries()) downloadFile('My-Journal-' + fileStamp() + '.doc', 'application/msword', journalAsHTML(false)); });
    $('#jDownloadTxt').addEventListener('click', function () { if (needEntries()) downloadFile('My-Journal-' + fileStamp() + '.txt', 'text/plain;charset=utf-8', journalAsText()); });
    $('#jPrint').addEventListener('click', function () {
      if (!needEntries()) return;
      $('#journalPrint').innerHTML = journalAsHTML(true);
      document.body.classList.add('printing-journal');
      var done = function () { document.body.classList.remove('printing-journal'); window.removeEventListener('afterprint', done); };
      window.addEventListener('afterprint', done);
      try { window.print(); } catch (err) {}
      setTimeout(done, 1500);
    });
  }

  /* ---------------- the deck: shuffle, fan, choose, flip ---------------- */
  var JOURNAL_BTN = $('#journalThisCard');   // moved under the guidebook message on each reading
  var DECK_SIZE = 12, FAN = 7;
  var stage = $('#stage');

  function buildDeck() {
    stage.innerHTML = '';
    busy = false;
    $('#reshuffleBtn').hidden = true;
    var btn = $('#shuffleBtn');
    btn.disabled = false;
    btn.hidden = false;
    stage.classList.add('deck-ready');
    for (var i = 0; i < DECK_SIZE; i++) {
      var el = document.createElement('button');
      el.type = 'button';
      el.className = 'dcard';
      el.tabIndex = -1;
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = '<span class="flipper"><span class="face back"><img src="' + DECK.back + '" alt="" draggable="false"></span><span class="face front"></span></span>';
      el._base = 'translate(' + (-i * 0.35) + 'px,' + (-i * 0.7) + 'px)';
      el.style.transform = el._base;
      el.style.zIndex = String(i + 1);
      stage.appendChild(el);
    }
  }

  function animate(el, frames, opts) {
    if (!el.animate) { el.style.transform = frames[frames.length - 1].transform || el.style.transform; return Promise.resolve(); }
    return el.animate(frames, opts).finished.catch(function () {});
  }

  // One riffle: the deck splits into two halves that spring apart and fall back together, interleaving.
  function riffle(cards, round) {
    var half = cards.length / 2;
    return Promise.all(cards.map(function (el, i) {
      var left = round % 2 ? i % 2 === 0 : i < half;
      var dir = left ? -1 : 1;
      var lift = 6 + (i % 4) * 3;
      var order = left ? i : (i - half);
      return animate(el, [
        { transform: el._base },
        { transform: 'translate(' + (dir * 62) + '%,' + (-lift) + 'px) rotate(' + (dir * 9) + 'deg)', offset: .38 },
        { transform: 'translate(' + (dir * 30) + '%,' + (-lift / 2) + 'px) rotate(' + (dir * 4) + 'deg)', offset: .62 },
        { transform: el._base }
      ], { duration: 820, delay: Math.max(0, order) * 26, easing: 'cubic-bezier(.45,.05,.3,1)' });
    }));
  }

  // A quick cut: top half lifts away and drops back underneath.
  function cut(cards) {
    var top = cards.slice(cards.length / 2);
    return Promise.all(top.map(function (el, i) {
      return animate(el, [
        { transform: el._base },
        { transform: 'translate(0,-' + (85 + i) + '%) rotate(-2deg)', offset: .5 },
        { transform: el._base }
      ], { duration: 640, easing: 'cubic-bezier(.5,0,.3,1)' });
    }));
  }

  function fanOut(cards) {
    var fanCards = cards.slice(-FAN);
    var rest = cards.slice(0, cards.length - FAN);
    var w = fanCards[0].offsetWidth;
    var avail = stage.clientWidth - w * 1.12 - 16;   // room for the rotated outer cards
    var step = Math.min(w * 0.46, avail / (FAN - 1));
    rest.forEach(function (el) {
      animate(el, [{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' }).then(function () { el.style.visibility = 'hidden'; });
    });
    return Promise.all(fanCards.map(function (el, j) {
      var k = j - (FAN - 1) / 2;
      var t = 'translate(' + (k * step) + 'px,' + (Math.abs(k) * Math.abs(k) * 5 + 14) + 'px) rotate(' + (k * 7) + 'deg) scale(.82)';
      el._fan = t;
      return animate(el, [{ transform: el.style.transform }, { transform: t }], {
        duration: reduceMotion ? 1 : 560, delay: reduceMotion ? 0 : j * 75, easing: 'cubic-bezier(.2,.8,.2,1)'
      }).then(function () { el.style.transform = t; });
    })).then(function () { return fanCards; });
  }

  function shuffle() {
    if (busy) return;
    busy = true;
    var btn = $('#shuffleBtn');
    btn.disabled = true;
    stage.classList.remove('deck-ready');
    $('#drawHint').textContent = 'Shuffling…';
    var cards = Array.prototype.slice.call(stage.querySelectorAll('.dcard'));

    var seq = reduceMotion
      ? Promise.resolve()
      : riffle(cards, 0).then(function () { return riffle(cards, 1); })
          .then(function () { return cut(cards); })
          .then(function () { return riffle(cards, 2); });

    seq.then(function () { return fanOut(cards); }).then(function (fanCards) {
      btn.hidden = true;
      if (mode === 'play') $('#drawIntro').hidden = true;
      $('#reshuffleBtn').hidden = mode !== 'play';
      $('#drawHint').textContent = DECK.route === 'cancer-care'
        ? 'Choose the message that feels right, or shuffle again as many times as you like.'
        : mode === 'play'
        ? 'Choose a card that calls to you, or shuffle again as many times as you like.'
        : 'Choose the card that calls to you. The first card you feel drawn to is your card for today’s journal.';
      fanCards.forEach(function (el, j) {
        el.classList.add('pickable');
        el.tabIndex = 0;
        el.removeAttribute('aria-hidden');
        el.setAttribute('aria-label', 'Choose card ' + (j + 1) + ' of ' + FAN);
        el.addEventListener('click', function () { choose(el, fanCards); }, { once: true });
      });
      fanCards[Math.floor(FAN / 2)].focus({ preventScroll: true });
    });
  }

  function choose(el, fanCards) {
    if (!busy || el.dataset.chosen) return;
    el.dataset.chosen = '1';
    $('#reshuffleBtn').hidden = true;
    var play = mode === 'play';
    if (!play && todaysCard()) { busy = false; showToday(true); return; } // already chosen today (e.g. in another tab)
    var card = play ? DECK.cards[randomInt(DECK.cards.length)] : pickCardFor(user.email);
    var today = cardDay();
    if (!play) saveDraw(user.email, today, card.n);

    fanCards.forEach(function (c) {
      c.classList.remove('pickable');
      c.tabIndex = -1;
      if (c !== el) {
        animate(c, [{ transform: c.style.transform, opacity: 1 }, { transform: c.style.transform + ' translateY(60px)', opacity: 0 }],
          { duration: 420, easing: 'ease-in', fill: 'forwards' });
      }
    });

    el.querySelector('.front').appendChild(renderFace(card));
    el.style.zIndex = '50';
    $('#drawHint').textContent = play ? 'Your card…' : 'Your card for today…';

    animate(el, [{ transform: el.style.transform }, { transform: 'translate(0,-6px) rotate(0deg) scale(1.08)' }],
      { duration: reduceMotion ? 1 : 520, easing: 'cubic-bezier(.2,.8,.2,1)' })
      .then(function () {
        el.style.transform = 'translate(0,-6px) rotate(0deg) scale(1.08)';
        el.querySelector('.flipper').classList.add('flipped');
        return wait(reduceMotion ? 50 : 1300);
      })
      .then(function () {
        busy = false;
        $('#table').hidden = true;
        if (play) { $('#drawHint').textContent = ''; $('#drawIntro').hidden = true; showPlayReading(card, true); return; }
        $('#drawHint').textContent = '';
        showReading(card, today, true);
      });
  }

  $('#shuffleBtn').addEventListener('click', shuffle);
  $('#modeWork').addEventListener('click', function () { if (mode !== 'work') setMode('work'); });
  $('#modePlay').addEventListener('click', function () { if (mode !== 'play') setMode('play'); });
  PLAY_BTN.addEventListener('click', function () {
    PLAY_BTN.hidden = true;
    $('#reading').hidden = true;
    $('#table').hidden = false;
    buildDeck();
    $('#shuffleBtn').hidden = true;
    $('#table').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
    shuffle();
  });
  // Not drawn to any of the fanned cards? Gather them up and shuffle again, as often as they like.
  $('#reshuffleBtn').addEventListener('click', function () {
    if (mode !== 'play' && todaysCard()) { showToday(true); return; }
    buildDeck();
    $('#shuffleBtn').hidden = true;
    shuffle();
  });
  // Tapping the face-down deck shuffles it too (before the cards are fanned out).
  stage.addEventListener('click', function (e) {
    if (busy || $('#shuffleBtn').hidden || !e.target.closest('.dcard')) return;
    shuffle();
  });
  $('#backToday').addEventListener('click', function () { showToday(true); });
  // Keep the dashboard current if it is left open past 5am, or reopened later.
  var lastCardDay = dayKey(cardDay());
  function refreshIfNewDay() {
    var k = dayKey(cardDay());
    if (busy || !user || $('[data-view="dashboard"]').hidden) { lastCardDay = k; return; }
    // (applies to whichever deck is on screen)
    if (k !== lastCardDay) { lastCardDay = k; showToday(false); }
  }
  setInterval(refreshIfNewDay, 60e3);
  // Countdown to the next daily inner work card (5am), ticking every second.
  function tickCountdown() {
    var el = $('#nextCardNote'); if (!el || $('#againBox').hidden) return;
    var ms = Math.max(0, nextCardTime() - new Date()), t = Math.floor(ms / 1000);
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), sec = t % 60;
    el.textContent = pad(h) + ':' + pad(m) + ':' + pad(sec);
    if (ms === 0) refreshIfNewDay();
  }
  setInterval(tickCountdown, 1000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refreshIfNewDay(); });

  /* ---------------- routing ---------------- */
  var VIEWS = ['home', 'join', 'dashboard', 'welcome'];   // deck pages (DECKS) show the dashboard view
  // The deck a member opens to: Cancer Care Cards for that one-off purchase, otherwise Boundaries.
  function homeDeck() {
    var m = Auth.current();
    return m && m.plan === 'cancer-care' ? 'cancer-care' : 'dashboard';
  }
  function go(view) {
    if (location.hash === '#' + view) route(); else location.hash = view;
  }
  var lastRefresh = 0, authKnown = false;
  function route() {
    var v = (location.hash || '#home').slice(1);
    var member = Auth.current();
    // Until we know whether someone is signed in, don't flash the join page on member pages.
    if (!authKnown && (DECKS[v] || v === 'home-deck')) {
      document.querySelectorAll('[data-view]').forEach(function (s) { s.hidden = true; });
      return;
    }
    if (IS_APP && v === 'account') { if (member) { scrollToAccount(); return; } v = 'home-deck'; }
    if (IS_APP && !DECKS[v] && v !== 'join' && v !== 'home-deck' && v !== 'welcome') v = 'home-deck';   // no homepage in the app
    if (v === 'welcome' && (!IS_APP || member)) v = 'home-deck';
    if (IS_APP && v === 'home-deck' && !member) v = 'welcome';
    if (v === 'home-deck') { if (member) { location.replace('#' + homeDeck()); return; } v = 'join'; }
    var deck = DECKS[v] || null;
    if (deck) v = 'dashboard';
    if (VIEWS.indexOf(v) < 0) v = 'home';
    if (v === 'dashboard' && !member) v = 'join';
    // Signed up but not paid yet (or just back from checkout while Stripe catches up).
    if (member && !member.plan && (v === 'dashboard' || v === 'join')) {
      if (Date.now() - lastRefresh > 5000) { lastRefresh = Date.now(); Auth.refresh().then(route); return; }
      v = 'join';
    }
    if (v === 'join' && member && member.plan) { location.replace('#' + homeDeck()); return; }
    // Cancer Care Cards only (one-off): the other decks are part of the All decks membership.
    if (v === 'dashboard' && member && member.plan === 'cancer-care') {
      var mine = homeDeck(), want = deck ? deck.route : 'dashboard';
      if (want !== mine) { lockedNotice = want; location.replace('#' + mine); return; }
    }
    document.title = v === 'home' ? 'HarperHolistic · Healing Inspiration Cards by Gillian Harper'
      : v === 'welcome' ? 'HarperHolistic'
      : v === 'join' ? (member ? 'Finish joining' : 'Join or sign in') + ' · HarperHolistic'
      : ((deck || BOUNDARIES).name) + ' · HarperHolistic';
    document.body.classList.toggle('is-member', !!member);
    $('#acctEmail').textContent = member ? member.email : '';
    document.body.classList.toggle('needs-pay', !!(member && !member.plan));
    if (v === 'join') showJoinMode(member);
    if (IS_APP) {
      if (v === 'join' && !(member && !member.plan)) setTab('signin');
      $('#appNoPay').hidden = !(v === 'join' && member && !member.plan);
    }
    document.querySelectorAll('[data-view]').forEach(function (s) { s.hidden = s.getAttribute('data-view') !== v; });
    if (v !== 'dashboard') document.body.classList.remove('deck-simple', 'deck-earth', 'deck-cancer');   // deck colours only on deck pages
    if (v === 'dashboard') initDashboard(deck || BOUNDARIES);
    if (IS_APP) {
      var cur = v === 'dashboard' ? (deck ? deck.route : 'dashboard') : '';
      if (cur) window.__lastDeck = cur;
      document.querySelectorAll('#appTabs a').forEach(function (a) { a.classList.toggle('on', a.getAttribute('data-tabfor') === cur); });
      document.body.classList.toggle('app-tabbed', v === 'dashboard');
    }
    showLockedNotice(v === 'dashboard');
    window.scrollTo(0, 0);
  }

  // Shown on a one-deck member's dashboard after they tried to open another deck.
  var lockedNotice = null;
  var DECK_NAMES = { dashboard: 'Boundaries are my Love Language', 'earth-magick': "Momma’s Earth Magick", 'cancer-care': 'Cancer Care Cards' };
  function showLockedNotice(onDash) {
    var el = $('#lockedNote');
    if (!onDash || !lockedNotice) { el.hidden = true; return; }
    $('#lockedText').textContent = DECK_NAMES[lockedNotice] + ' is part of the All decks membership. Your purchase includes Cancer Care Cards.';
    el.hidden = false;
    lockedNotice = null;
  }

  // The join page doubles as "finish joining" for members who have not paid yet.
  function showJoinMode(member) {
    var pending = !!(member && !member.plan);
    if (IS_APP) { $('#joinTabs').hidden = true; $('#signinForm').hidden = pending; $('#joinForm').hidden = true; return; }
    document.querySelectorAll('#joinForm .acct-field').forEach(function (el) { el.hidden = pending; });
    $('#joinPending').hidden = !pending;
    if (pending) {
      $('#joinPendingName').textContent = member.name;
      var wanted = store.get('hh:plan-choice:' + member.email);
      if (wanted && $('#plan-' + wanted) && !$('#plan-' + wanted).closest('[hidden]')) $('#plan-' + wanted).checked = true;
      $('#joinForm input[name="plan"]:checked').dispatchEvent(new Event('change'));
    }
    $('#joinTabs').hidden = pending;
    if (pending) setTab('join');
  }

  (function wireDecksMenu() {
    var menu = $('#decksMenu');
    if (!menu) return;
    menu.addEventListener('click', function (e) { if (e.target.closest('a')) menu.open = false; });
    document.addEventListener('click', function (e) { if (menu.open && !menu.contains(e.target)) menu.open = false; });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && menu.open) { menu.open = false; menu.querySelector('summary').focus(); } });
  })();

  /* ---------------- sharing a card (instead of screenshots) ----------------
     Makes a branded picture of the card (artwork + "@harper.holistic · harperholistic.xyz") and opens the
     phone's share sheet, so members can post it to Instagram, TikTok, Facebook or send it to a friend. */
  var shownCard = null;
  function loadImg(src) {
    return new Promise(function (ok, fail) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = fail; i.src = src; });
  }
  function shareImage(card) {
    return loadImg(card.image).then(function (img) {
      var W = 1080, pad = 60, cw = W - pad * 2, ch = Math.round(cw * img.naturalHeight / img.naturalWidth);
      var H = pad + ch + 250, c = document.createElement('canvas'); c.width = W; c.height = H;
      var x = c.getContext('2d');
      var g = x.createRadialGradient(W / 2, H * 0.35, 50, W / 2, H * 0.4, H * 0.8);
      g.addColorStop(0, '#3b2153'); g.addColorStop(1, '#170d20'); x.fillStyle = g; x.fillRect(0, 0, W, H);
      x.save(); x.shadowColor = 'rgba(0,0,0,.55)'; x.shadowBlur = 40; x.shadowOffsetY = 16;
      x.drawImage(img, pad, pad, cw, ch); x.restore();
      x.textAlign = 'center';
      x.fillStyle = '#f1e7f6'; x.font = '500 46px "Cormorant Garamond", Georgia, serif';
      x.fillText('Healing Inspiration Cards by Gillian Harper', W / 2, pad + ch + 105);
      x.fillStyle = '#e9c97e'; x.font = '600 38px "DM Sans", Arial, sans-serif';
      x.fillText('@harper.holistic  ·  harperholistic.xyz', W / 2, pad + ch + 175);
      return new Promise(function (ok) { c.toBlob(ok, 'image/jpeg', 0.9); });
    });
  }
  function blobToBase64(b) {
    return new Promise(function (ok) { var r = new FileReader(); r.onload = function () { ok(String(r.result).split(',')[1]); }; r.readAsDataURL(b); });
  }
  function countShare() {
    if (!user) return;
    var k = 'hh:shares:' + user.email, n = parseInt(store.get(k) || '0', 10) || 0;
    store.set(k, String(n + 1));
  }
  function sendPicture(blobPromise, name, text, btn, msg) {
    btn.disabled = true; msg.textContent = 'Getting it ready…';
    blobPromise.then(function (blob) {
      var FS = IS_APP ? nativePlugin('Filesystem') : null, SH = IS_APP ? nativePlugin('Share') : null;
      if (FS && SH) {                                   // phone app: save to the app's cache, then the share sheet
        return blobToBase64(blob).then(function (data) {
          return FS.writeFile({ path: name, data: data, directory: 'CACHE' });
        }).then(function (w) {
          return SH.share({ title: 'HarperHolistic', text: text, files: [w.uri] });
        });
      }
      var file = null;
      try { file = new File([blob], name, { type: 'image/jpeg' }); } catch (e) {}
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        return navigator.share({ files: [file], title: 'HarperHolistic', text: text });
      }
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;   // computers: save the picture
      document.body.appendChild(a); a.click(); a.remove();
      msg.textContent = 'Picture saved. Post it and tag @harper.holistic ♡';
      return 'saved';
    }).then(function (r) {
      countShare();
      if (r !== 'saved') msg.textContent = 'Thank you for sharing ♡ Tag @harper.holistic so Gill can see it.';
    }).catch(function (err) {
      msg.textContent = err && (err.name === 'AbortError' || /cancel/i.test(err.message || '')) ? '' : 'Sharing didn’t work this time. Please try again.';
    }).then(function () { btn.disabled = false; });
  }
  $('#shareCard').addEventListener('click', function () {
    var card = shownCard;
    if (!card || !card.image) return;
    sendPicture(shareImage(card), 'harperholistic-' + (card.deck.id || 'card') + '-' + card.n + '.jpg',
      card.title + ' ✨ Healing Inspiration Cards by Gillian Harper @harper.holistic harperholistic.xyz', this, $('#shareMsg'));
  });

  /* ---------------- daily affirmation card (members' Boundaries page) ----------------
     Switched on by "affirmationsLive" in content/site.js. Each member gets a different card on the same day
     (their member id shifts the order) and moves through every card in turn; it changes at 5am like the cards. */
  function affirmationFor(memberId, date) {
    var list = window.HH_AFFIRMATIONS || [];
    if (!list.length) return null;
    var h = 0, id = String(memberId || '');
    for (var i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
    return list[(dayIndex(date) + h) % list.length];
  }
  var shownAffirmation = null;
  /* Members' January gift: the 2027 planner. Shown to signed-in members on their Boundaries page. */
  function renderBonus() {
    var sec = $('#bonusSection'); if (!sec) return;
    var on = !!(SITE.memberBonus && user && DECK === BOUNDARIES);
    sec.hidden = !on;
    if (on) $('#bonusLink').href = SITE.memberBonus;
  }

  function renderAffirmation() {
    var sec = $('#affirmSection');
    var on = !!(SITE.affirmationsLive && user && DECK === BOUNDARIES);
    var a = on ? affirmationFor(user.id, cardDay()) : null;
    sec.hidden = !a;
    if (!a) return;
    shownAffirmation = a;
    var img = $('#affirmImg');
    img.src = a.image.replace(/^images\/affirmations\//, 'images/affirmations/sm/');
    img.srcset = img.src + ' 540w, ' + a.image + ' 1080w';
    img.sizes = '340px';
    img.alt = 'Today’s affirmation: ' + a.text;
    $('#affirmNext').textContent = 'A new affirmation every morning';
    // the 3 days before today, newest first
    var row = $('#affirmRow'); row.textContent = '';
    for (var k = 1; k <= 3; k++) {
      var d = cardDay(); d.setDate(d.getDate() - k);
      var p = affirmationFor(user.id, d);
      var b = document.createElement('button'); b.type = 'button'; b.className = 'dayaff-thumb';
      b.setAttribute('aria-label', 'Open the affirmation from ' + d.toLocaleDateString(undefined, { weekday: 'long' }));
      var t = new Image(); t.src = p.image.replace(/^images\/affirmations\//, 'images/affirmations/sm/'); t.alt = p.text;
      t.width = 540; t.height = 675; t.loading = 'lazy'; t.draggable = false;
      var l = document.createElement('span');
      l.textContent = k === 1 ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' });
      b.appendChild(t); b.appendChild(l);
      b.addEventListener('click', openAffirmation.bind(null, p));
      row.appendChild(b);
    }
  }
  function openAffirmation(a) {
    lastFocus = document.activeElement;
    lbCard.innerHTML = ''; lbCard.style.transform = '';
    applyRatio(lb, { ratio: [4, 5] });
    var big = new Image(); big.src = a.image; big.alt = a.text; big.className = 'face-img'; big.draggable = false;
    lbCard.appendChild(big);
    lb.hidden = false; document.body.classList.add('lb-open');
    $('#lbClose').focus({ preventScroll: true });
  }
  $('#affirmCard').addEventListener('click', function () { if (shownAffirmation) openAffirmation(shownAffirmation); });
  $('#affirmShare').addEventListener('click', function () {
    var a = shownAffirmation; if (!a) return;
    var jpeg = loadImg(a.image).then(function (img) {            // apps take JPEG more reliably than WebP
      var c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      c.getContext('2d').drawImage(img, 0, 0);
      return new Promise(function (ok) { c.toBlob(ok, 'image/jpeg', 0.92); });
    });
    sendPicture(jpeg, 'harperholistic-affirmation.jpg', a.text + ' ✨ @harper.holistic harperholistic.xyz', this, $('#affirmNext'));
  });

  /* ---------------- keeping the artwork in the membership ----------------
     Websites can't fully stop screenshots, so: no "save image" on the cards, the cards blur while the page
     isn't in front (app switcher, many snipping tools), on the Print Screen key and when printing. In the
     app, Android blocks screenshots completely and iPhone blurs the cards while the screen is recorded. */
  (function protectCards() {
    document.addEventListener('contextmenu', function (e) {
      if (e.target.closest && e.target.closest('.face-img, .reading-card, .lb-card, .dcard, .deck-sections')) e.preventDefault();
    });
    document.addEventListener('dragstart', function (e) { if (e.target.classList && e.target.classList.contains('face-img')) e.preventDefault(); });
    var root = document.documentElement, t = null;
    function shield(on, ms) {
      clearTimeout(t); root.classList.toggle('shield', on);
      if (on && ms) t = setTimeout(function () { root.classList.remove('shield'); }, ms);
    }
    document.addEventListener('visibilitychange', function () { shield(document.visibilityState === 'hidden'); });
    window.addEventListener('blur', function () { if (document.body.classList.contains('is-member')) shield(true); });
    window.addEventListener('focus', function () { shield(false); });
    document.addEventListener('keyup', function (e) {
      if (e.key === 'PrintScreen') { shield(true, 2500); try { navigator.clipboard.writeText(''); } catch (er) {} }
    });
    // iPhone app: iOS tells us after a screenshot was taken; point to the share button.
    window.addEventListener('hh-screenshot', function () {
      if (!document.body.classList.contains('is-member')) return;
      var m = $('#shareMsg');
      if (m && !$('#reading').hidden) m.textContent = 'The cards are for members only. Tap “Share this card” to share it with the HarperHolistic frame ♡';
    });
    document.addEventListener('keydown', function (e) {
      // Mac screenshot shortcuts (Cmd+Shift+3/4/5) and Windows Snipping Tool (Win+Shift+S)
      if (e.shiftKey && (e.metaKey || e.key === 'Meta') && /^[345sS]$/.test(e.key)) shield(true, 3000);
    });
  })();

  /* ---------------- your account: delete, daily reminder (app) ---------------- */
  (function initAccount() {
    var dlg = $('#deletePrompt');
    function close() { dlg.hidden = true; $('#deleteConfirm').value = ''; $('#deleteError').textContent = ''; }
    $('#deleteAcctBtn').addEventListener('click', function () { dlg.hidden = false; $('#deleteConfirm').focus(); });
    $('#deleteCancel').addEventListener('click', close);
    $('#deleteGo').addEventListener('click', function () {
      if ($('#deleteConfirm').value.trim().toUpperCase() !== 'DELETE') { $('#deleteError').textContent = 'Type DELETE to confirm.'; return; }
      var b = this; b.disabled = true;
      Auth.deleteAccount().then(function () {
        cancelReminder(); close(); b.disabled = false;
        document.body.classList.remove('is-member');
        go('home');
      }, function (err) { b.disabled = false; $('#deleteError').textContent = err.message; });
    });
    $('#appSignOut').addEventListener('click', function () { Auth.signOut().then(function () { go('home'); }); document.body.classList.remove('is-member'); });
    $('#appNoPayOut').addEventListener('click', function () { Auth.signOut().then(function () { go('home'); }); });

    var LN = IS_APP ? nativePlugin('LocalNotifications') : null;
    if (!LN) { $('#reminderRow').hidden = true; return; }
    var on = $('#remindOn'), time = $('#remindTime'), msg = $('#remindMsg');
    on.checked = store.get('hh:remind') === '1';
    time.value = store.get('hh:remind-time') || '08:00';
    function schedule() {
      var hm = (time.value || '08:00').split(':');
      return LN.cancel({ notifications: [{ id: 1 }] }).catch(function () {}).then(function () {
        return LN.schedule({ notifications: [{ id: 1, title: 'Your card is ready', body: 'Take a slow breath and choose today’s card.',
          schedule: { on: { hour: +hm[0], minute: +hm[1] }, allowWhileIdle: true } }] });
      });
    }
    function save() {
      store.set('hh:remind-time', time.value);
      if (!on.checked) { store.set('hh:remind', '0'); cancelReminder(); msg.textContent = ''; return; }
      LN.requestPermissions().then(function (r) {
        if (r && r.display !== 'granted') throw new Error('Notifications are turned off for HarperHolistic. Turn them on in your phone’s Settings.');
        return schedule();
      }).then(function () {
        store.set('hh:remind', '1'); msg.textContent = 'Reminder set for ' + time.value + ' each day.';
      }).catch(function (err) { on.checked = false; store.set('hh:remind', '0'); msg.textContent = err.message || 'We could not set the reminder.'; });
    }
    on.addEventListener('change', save);
    time.addEventListener('change', function () { if (on.checked) save(); else store.set('hh:remind-time', time.value); });
    cancelReminder = function () { LN.cancel({ notifications: [{ id: 1 }] }).catch(function () {}); store.set('hh:remind', '0'); on.checked = false; };
  })();
  function cancelReminder() {}
  // App tab bar "Account": jump to "Your account" on the deck page being shown.
  function scrollToAccount() {
    var back = window.__lastDeck || 'dashboard';
    history.replaceState(null, '', '#' + back);
    if (document.querySelector('[data-view="dashboard"]').hidden) route();
    setTimeout(function () { var el = $('#accountSection'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60);
    document.querySelectorAll('#appTabs a').forEach(function (a) { a.classList.toggle('on', a.getAttribute('data-tabfor') === 'account'); });
  }

  $('#year').textContent = new Date().getFullYear();
  (function trialCopy() {
    var d = +(SITE.trialDays || 0);
    if (!d || IS_APP) return;
    document.querySelectorAll('[data-trial]').forEach(function (el) { el.textContent = 'First ' + d + ' days free'; el.hidden = false; });
    document.querySelectorAll('[data-trial-badge]').forEach(function (el) { el.textContent = '✦ First ' + d + ' days free · cancel anytime ✦'; el.hidden = false; });
    document.querySelectorAll('[data-trial-cta]').forEach(function (el) { el.textContent = 'Start ' + d + ' days free'; });
    document.querySelectorAll('[data-trial-note]').forEach(function (el) { el.textContent = 'Cancel anytime'; el.hidden = false; });
    document.querySelectorAll('[data-trial-inline]').forEach(function (el) { el.textContent = d + ' days free'; el.hidden = false; });
    $('#joinTrialPill').textContent = d + ' DAYS FREE';
    $('#joinTrialText').textContent = 'Choose your daily card on all three decks and write in your journal, free for ' + d + ' days. You won’t be charged until day ' + (d + 1) + ', and you can cancel any time before then.';
    $('#joinTrial').hidden = false;
    $('#joinGo').textContent = 'Start my ' + d + '-day free trial';
    $('#joinPayNote').textContent = 'Next, Stripe asks for your card. You won’t be charged for ' + d + ' days, and you can cancel any time before then. Card details never touch this website.';
  })();
  if (IS_APP) $('#signinKeep').checked = true;   // phones stay signed in, like other apps
  initHome();
  initAuthForms();
  // Optional visitor statistics (privacy-friendly Plausible): switched on by "analytics" in content/site.js.
  (function () {
    var A = SITE.analytics || {};
    if (A.provider !== 'plausible' || !A.domain) return;
    var sc = document.createElement('script');
    sc.defer = true; sc.setAttribute('data-domain', A.domain); sc.src = 'https://plausible.io/js/script.hash.outbound-links.js';
    document.head.appendChild(sc);
  })();
  window.addEventListener('hashchange', route);
  route();                                  // show the page straight away…
  Auth.ready().then(function () { authKnown = true; route(); }); // …then again once sign-in is known
})();
