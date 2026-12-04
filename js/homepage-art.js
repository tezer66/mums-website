/* Homepage: adds the big card artwork behind each top slide and the
   "Guided by experience" card row to About Gill. */
(function () {
  var ARTS = ['images/cards/card-12.webp', 'images/cancer-care/card-01.webp', 'images/earth-magick/card-05.webp'];
  var GX = [['images/cards/card-01.webp', 'Boundaries', '44 cards'], ['images/cancer-care/card-15.webp', 'Cancer Care', '44 messages'],
    ['images/earth-magick/card-05.webp', 'Momma’s Earth Magick', '44 rituals'], ['images/reiki-cho-ku-rei.webp', 'Distant Reiki', 'Book a session with Gill'],
    ['images/affirmations/aff-02.webp', 'Affirmations', 'A new one every morning']];
  // short description under each card in Guided by experience
  var DESC = { 'Boundaries': 'Speak your truth, protect your energy and come home to yourself.',
    'Cancer Care': 'Gentle words to send someone you love who is going through cancer.',
    'Momma’s Earth Magick': 'Earth rituals and affirmations to release, trust and begin again.',
    'Distant Reiki': 'Healing energy sent to you wherever you are in the world.',
    'Affirmations': 'A fresh card each morning to carry with you through the day.' };
  var GILL = true; // photos of Gill
  if (GILL) GX[3] = ['images/gill/gill-lotus.webp', 'Distant Reiki', 'Book a session with Gill', 'Gillian Harper meditating among the trees'];
  function gillPhotos() {
    var about = document.querySelector('.hp-about-text');
    if (about) { var f = document.createElement('figure'); f.className = 'gill-face';
      f.innerHTML = '<img src="images/gill/gill-long.webp" width="480" height="1069" alt="Gillian Harper, smiling">'; about.prepend(f); }
    var story = document.getElementById('aboutStory'), grid = story && story.closest('.hp-cta-grid');
    // heading across the top, then photo and story side by side with their tops level
    if (grid) { grid.classList.add('gill-grid');
      var p = document.createElement('figure'); p.className = 'gill-tall';
      p.innerHTML = '<img src="images/gill/gill-prayer.webp" width="640" height="1048" loading="lazy" alt="Gillian Harper meditating under a tree in Koh Samui">';
      grid.querySelector('.hp-h2').after(p); }
  }
  function run() {
    if (GILL) gillPhotos();
    var band = document.getElementById('hp-decks'), art = document.createElement('div'); art.className = 'band-art';
    // the first slide's background is one of five Boundaries cards, picked at random each time the page opens
    var POOL = ['01', '12', '28', '40', '41'], pick = Math.floor(Math.random() * POOL.length);
    ARTS[0] = 'images/cards/card-' + POOL[pick] + '.webp';
    // Cancer Care and Earth Magick slides also pick one of their cards at random
    function any(a) { return a[Math.floor(Math.random() * a.length)]; }
    ARTS[1] = 'images/cancer-care/card-' + any(['01', '14']) + '.webp';
    ARTS[2] = 'images/earth-magick/card-' + any(['04', '05']) + '.webp';
    // computers and iPads get the sharpened, double-size pictures (phones don't show them at all)
    var big = innerWidth > 760 && innerWidth * (devicePixelRatio || 1) > 1400;
    function hero(src) { return big ? src.replace(/^images\/([^/]+)\/(card-\d+)\.webp$/, 'images/hero/$1-$2.webp') : src; }
    ARTS.forEach(function (src, i) { var d = document.createElement('div'); if (i === 0) { d.className = 'on'; d.style.backgroundImage = 'url(' + hero(src) + ')'; } art.appendChild(d); });
    band.prepend(art);
    if (POOL[pick] === '12') art.firstChild.classList.add('art-c12');
    if (/card-04/.test(ARTS[2])) art.children[2].classList.add('art-em04');
    // the other two slides' pictures load once the page has finished loading
    function rest() { art.querySelectorAll('div').forEach(function (d, i) { if (i > 0 && ARTS[i]) d.style.backgroundImage = 'url(' + hero(ARTS[i]) + ')'; }); }
    if (document.readyState === 'complete') setTimeout(rest, 800); else addEventListener('load', function () { setTimeout(rest, 800); });
    var slides = band.querySelectorAll('.deck-slide');
    function sync() { var k = 0; slides.forEach(function (s, i) { if (s.getAttribute('aria-hidden') !== 'true') k = i; }); art.querySelectorAll('div').forEach(function (d, i) { d.classList.toggle('on', i === k); }); }
    slides.forEach(function (s) { new MutationObserver(sync).observe(s, { attributes: true, attributeFilter: ['aria-hidden'] }); });
    sync();
    // chosen card: the band takes on that card's artwork, with a golden glow and sparkles
    var chosen = document.createElement('div'); chosen.className = 'chosen'; art.appendChild(chosen);
    var glow = document.createElement('div'); glow.className = 'pv-glow'; band.prepend(glow);
    function burst(face) {
      var br = band.getBoundingClientRect(), fr = face.getBoundingClientRect();
      var cx = fr.left + fr.width / 2 - br.left, cy = fr.top + fr.height / 2 - br.top;
      glow.style.setProperty('--gx', cx + 'px'); glow.style.setProperty('--gy', cy + 'px');
      band.classList.remove('pv-burst'); void band.offsetWidth; band.classList.add('pv-burst');
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      for (var i = 0; i < 56; i++) {
        var sp = document.createElement('span'); sp.className = 'pv-spark';
        var a = Math.random() * Math.PI * 2, r = 120 + Math.random() * Math.max(br.width, br.height) * .55;
        sp.style.left = cx + 'px'; sp.style.top = cy + 'px';
        sp.style.setProperty('--tx', Math.cos(a) * r + 'px'); sp.style.setProperty('--ty', Math.sin(a) * r + 'px');
        sp.style.setProperty('--d', (1.2 + Math.random() * 1.1) + 's'); sp.style.animationDelay = (Math.random() * .25) + 's';
        var z = 12 + Math.random() * 20; sp.style.width = sp.style.height = z + 'px';
        band.appendChild(sp); setTimeout(function (n) { n.remove(); }.bind(null, sp), 2800);
      }
    }
    band.querySelectorAll('.try-result').forEach(function (res) {
      new MutationObserver(function () {
        if (res.hidden) { band.classList.remove('pv-revealed', 'pv-burst'); return; }
        var img = res.querySelector('.try-face img'); if (!img) return;
        chosen.style.backgroundImage = 'url(' + img.src + ')';
        band.classList.add('pv-revealed');
        burst(res.querySelector('.try-face'));
      }).observe(res, { attributes: true, attributeFilter: ['hidden'] });
    });
    // moving to another deck clears the chosen card's background
    slides.forEach(function (s) { new MutationObserver(function () { if (s.getAttribute('aria-hidden') === 'true') band.classList.remove('pv-revealed'); }).observe(s, { attributes: true, attributeFilter: ['aria-hidden'] }); });
    var story = document.getElementById('aboutStory'); if (!story) return;
    var cta = story.closest('.hp-band');
    var sec = document.createElement('div'); sec.className = 'wrap gx';
    sec.innerHTML = '<h2 class="hp-h2" style="text-align:center;margin:0">Guided by experience,<br><em style="color:#e9c97e">created with love</em></h2>' +
      '<p style="text-align:center;max-width:620px;margin:.8rem auto 0;opacity:.85">15 years in wellness in Dubai &amp; Koh Samui: yoga, reiki, sound healing, retreats and full moon ceremonies. Every card began as a lesson I had to learn myself.</p><div class="gx-row"></div>';
    var row = sec.querySelector('.gx-row');
    GX.forEach(function (g, i) {
      var it = document.createElement('div'); it.className = 'gx-item' + (i === 0 ? ' on' : '');
      it.innerHTML = '<div class="gx-pic"><img src="' + g[0] + '" alt="" loading="lazy"></div><p class="gx-cap"></p>';
      it.querySelector('img').alt = g[3] || g[1] + ' card artwork by Gillian Harper';
      var sp = it.querySelector('.gx-cap'); sp.textContent = g[1]; var sm = document.createElement('small'); sm.textContent = g[2]; sp.appendChild(sm);
      var ds = document.createElement('span'); ds.className = 'gx-desc'; ds.textContent = DESC[g[1]] || ''; sp.appendChild(ds);
      function on() { row.querySelectorAll('.gx-item').forEach(function (x) { x.classList.toggle('on', x === it); }); }
      it.addEventListener('mouseenter', on); it.addEventListener('click', on);
      row.appendChild(it);
    });
    // sits straight after the prices, above About Gill
    // its own dark starry band, so About Gill underneath can have a different colour
    var gband = document.createElement('div'); gband.className = 'hp-band hp-deep gx-band';
    gband.appendChild(sec); cta.before(gband);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
})();
