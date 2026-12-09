const slider = document.getElementById('duration-slider');
  const durationLabel = document.getElementById('duration-label');
  const setupOverlay = document.getElementById('setup-overlay');
  const introSlideEl = document.getElementById('intro-slide');
  const finalDashboardEl = document.getElementById('final-dashboard');
  const mainAlertTitle = document.getElementById('main-alert-title');
  const countdownDisplay = document.getElementById('countdown-display');
  const redStrobe = document.getElementById('red-strobe');

  let selectedMinutes = 5;
  let remainingSeconds = 300;
  let isPaused = false;
  let isMuted = false;
  let masterVol = 0.40;     // 0..1
  let sirenStopTimer = null;
  let ambientContext = null;
  let ambientNodes = [];
  let ambientGain = null;
  let synthSirenNodes = [];
  let synthSirenGain = null;
  let phase = 'setup'; // 'setup', 'intro', 'countdown', 'done'
  let slideIndex = 0;
  let slideTimeout = null;
  let timerInterval = null;

  // ===== Opening siren: plays briefly to get attention, then stops automatically =====
  // playbackRate with preservesPitch=false raises/lowers pitch together with speed.
  const siren = new Audio('../danger_siren.mp3');
  siren.loop = true;
  siren.preload = 'auto';
  ['preservesPitch', 'mozPreservesPitch', 'webkitPreservesPitch'].forEach(k => { if (k in siren) siren[k] = false; });

  const RATE_LOW = 0.70;    // deep, low-pitched start
  const RATE_HIGH = 1.45;   // sharp, high-pitched peak
  let introElapsedMs = 0;
  let introTotalMs = 0;
  let pitchTimer = null;
  let countdownTotal = 0;

  // ===== Time's-up horn and cold ambient loop for the Round 2 screen =====
  const hornSnd = new Audio('../timeup_horn.mp3');
  hornSnd.preload = 'auto';
  const chillSnd = new Audio('../reading_chill_ambient.wav');
  chillSnd.loop = true;
  chillSnd.preload = 'auto';
  let autoR2Timer = null, r2ClockTimer = null, r2Start = 0;

  function applyEndVolumes() {
    hornSnd.volume = Math.min(1, masterVol * 2.2);
    chillSnd.volume = Math.min(1, masterVol * 1.8);
  }
  function playSnd(a) {
    applyEndVolumes();
    if (isMuted) return;
    const pr = a.play(); if (pr && pr.catch) pr.catch(() => {});
  }
  function stopEndSounds() {
    hornSnd.pause(); hornSnd.currentTime = 0;
    chillSnd.pause(); chillSnd.currentTime = 0;
  }

  const timeupScreen = document.getElementById('timeup-screen');
  const round2Screen = document.getElementById('round2-screen');

  function leaveEndScreens() {
    clearTimeout(autoR2Timer); clearInterval(r2ClockTimer);
    timeupScreen.classList.remove('show');
    round2Screen.classList.remove('show');
    stopR2Particles();
    stopEndSounds();
    stopReadingAmbient();
    clearTimeout(sirenStopTimer);
  }

  function showTimeUp() {
    clearInterval(timerInterval);
    stopSirenLoop();
    stopReadingAmbient();
    clearTimeout(sirenStopTimer);
    clearTimeout(autoR2Timer);
    redStrobe.classList.remove('strobe-active');
    phase = 'timeup';
    mainAlertTitle.textContent = "TIME EXPIRED - SUBMIT RESPONSE";
    countdownDisplay.textContent = "00:00";
    countdownDisplay.classList.remove('timer-critical');
    round2Screen.classList.remove('show'); clearInterval(r2ClockTimer); stopR2Particles(); chillSnd.pause(); chillSnd.currentTime = 0;
    timeupScreen.classList.remove('show'); void timeupScreen.offsetWidth; timeupScreen.classList.add('show');
    hornSnd.currentTime = 0; playSnd(hornSnd);
    autoR2Timer = setTimeout(showRound2, 10000);
  }

  function showRound2() {
    clearTimeout(autoR2Timer);
    phase = 'round2';
    timeupScreen.classList.remove('show');
    hornSnd.pause(); hornSnd.currentTime = 0;
    round2Screen.classList.remove('show'); void round2Screen.offsetWidth; round2Screen.classList.add('show');
    stopReadingAmbient();
    chillSnd.currentTime = 0; playSnd(chillSnd);
    r2Start = Date.now();
    const wc = document.getElementById('r2-wait-clock');
    wc.textContent = '00:00';
    clearInterval(r2ClockTimer);
    r2ClockTimer = setInterval(() => { wc.textContent = formatTime(Math.floor((Date.now() - r2Start) / 1000)); }, 1000);
    startR2Particles();
  }

  function nextScreen() { if (phase === 'timeup') showRound2(); }
  function backScreen() {
    if (phase !== 'round2') return;
    clearTimeout(autoR2Timer);
    phase = 'timeup';
    round2Screen.classList.remove('show'); clearInterval(r2ClockTimer); stopR2Particles();
    chillSnd.pause(); chillSnd.currentTime = 0;
    timeupScreen.classList.add('show');
  }

  // Resume the countdown after +/- minutes or restart from either end screen
  function resumeCountdownFromEnd() {
    leaveEndScreens();
    redStrobe.classList.add('strobe-active');
    mainAlertTitle.textContent = 'EMERGENCY RESPONSE ACTIVATED';
    phase = 'countdown';
    enterFinalCountdownPhase();
    if (!isMuted) startReadingAmbient();
  }

  // Drifting ice-crystal particles for the Round 2 wait screen
  const r2Canvas = document.getElementById('r2-canvas');
  let r2Raf = null, r2Parts = [];
  function startR2Particles() {
    const ctx = r2Canvas.getContext('2d');
    const fit = () => { r2Canvas.width = innerWidth; r2Canvas.height = innerHeight; };
    fit(); window.addEventListener('resize', fit);
    r2Parts = Array.from({ length: 110 }, () => ({
      x: Math.random() * r2Canvas.width, y: Math.random() * r2Canvas.height,
      r: .6 + Math.random() * 2.6, vy: .15 + Math.random() * .6, vx: (Math.random() - .5) * .35, p: Math.random() * 6.28
    }));
    cancelAnimationFrame(r2Raf);
    const tick = () => {
      ctx.clearRect(0, 0, r2Canvas.width, r2Canvas.height);
      for (const q of r2Parts) {
        q.y += q.vy; q.p += .01; q.x += q.vx + Math.sin(q.p) * .3;
        if (q.y > r2Canvas.height + 5) { q.y = -5; q.x = Math.random() * r2Canvas.width; }
        ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, 6.283);
        ctx.fillStyle = 'rgba(190,235,255,' + (.25 + .45 * Math.abs(Math.sin(q.p))) + ')';
        ctx.shadowColor = 'rgba(120,210,255,.9)'; ctx.shadowBlur = 8; ctx.fill();
      }
      r2Raf = requestAnimationFrame(tick);
    };
    tick();
  }
  function stopR2Particles() { cancelAnimationFrame(r2Raf); r2Raf = null; }

  function setSirenRate(r) {
    siren.playbackRate = Math.min(4, Math.max(0.25, r));
  }

  // Pitch follows the phase: rises across the whole intro, then eases back to a
  // steady level during the countdown and climbs again in the final 30 seconds.
  function updatePitch() {
    if (phase === 'intro') {
      const t = introTotalMs ? Math.min(1, introElapsedMs / introTotalMs) : 1;
      setSirenRate(RATE_LOW + (RATE_HIGH - RATE_LOW) * t);
      siren.volume = masterVol * 0.25 * (0.45 + 0.55 * t);
    } else if (phase === 'countdown') {
      let r = 1.0;
      if (remainingSeconds <= 30) {
        r = 1.0 + (RATE_HIGH - 1.0) * (1 - remainingSeconds / 30);
      }
      setSirenRate(r);
      siren.volume = masterVol * 0.15;
    }
  }

  function startSyntheticSiren() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!ambientContext) ambientContext = new AudioCtx();
      if (ambientContext.state === 'suspended') ambientContext.resume().catch(() => {});
      const osc = ambientContext.createOscillator();
      const lfo = ambientContext.createOscillator();
      const lfoDepth = ambientContext.createGain();
      const gain = ambientContext.createGain();
      osc.type = 'sawtooth';
      osc.frequency.value = 650;
      lfo.type = 'sine';
      lfo.frequency.value = 0.85;
      lfoDepth.gain.value = 260;
      lfo.connect(lfoDepth);
      lfoDepth.connect(osc.frequency);
      gain.gain.value = masterVol * 0.04;
      synthSirenGain = gain;
      osc.connect(gain);
      gain.connect(ambientContext.destination);
      osc.start();
      lfo.start();
      synthSirenNodes = [osc, lfo, lfoDepth, gain];
    } catch (err) {
      showToast('Audio unavailable — check browser and speaker volume');
    }
  }

  function startSirenLoop() {
    stopSirenLoop();
    siren.currentTime = 0;
    setSirenRate(RATE_LOW);
    siren.volume = masterVol * 0.25;
    if (isMuted) return;
    const pr = siren.play();
    if (pr && pr.catch) {
      pr.catch(() => {
        if (phase === 'intro' && slideIndex < slides.length && !isMuted && !isPaused) startSyntheticSiren();
      });
    }
    let last = performance.now();
    pitchTimer = setInterval(() => {
      const now = performance.now();
      if (phase === 'intro' && !isPaused) introElapsedMs += now - last;
      last = now;
      updatePitch();
    }, 100);
  }

  function stopSirenLoop() {
    if (pitchTimer) { clearInterval(pitchTimer); pitchTimer = null; }
    siren.pause();
    synthSirenNodes.forEach(node => {
      try { if (node.stop) node.stop(); } catch (err) {}
      try { node.disconnect(); } catch (err) {}
    });
    synthSirenNodes = [];
    synthSirenGain = null;
  }

  // Original chill instrumental soundtrack for report / case-study reading.
  // This is generated in the browser and does not depend on an external audio file.
  function startReadingAmbient() {
    if (isMuted) return;
    try {
      chillSnd.loop = true;
      // chillSnd.volume = Math.min(0.92, Math.max(0.45, masterVol * 5.2));
      chillSnd.volume = Math.min(1.0, masterVol * 2.5);
      const musicPlay = chillSnd.play();
      if (musicPlay && musicPlay.catch) {
        musicPlay.catch(() => showToast('Background music could not play — keep reading_chill_ambient.wav beside the HTML file'));
      }
      return;
    } catch (err) {
      showToast('Background music unavailable — keep reading_chill_ambient.wav beside the HTML file');
    }
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!ambientContext) ambientContext = new AudioCtx();
      if (ambientContext.state === 'suspended') ambientContext.resume().catch(() => {});

      ambientGain = ambientContext.createGain();
      ambientGain.gain.value = masterVol * 0.28;
      ambientGain.connect(ambientContext.destination);

      [130.81, 164.81, 196.00].forEach((frequency, index) => {
        const osc = ambientContext.createOscillator();
        const voiceGain = ambientContext.createGain();
        osc.type = 'sine';
        osc.frequency.value = frequency;
        voiceGain.gain.value = [0.34, 0.22, 0.14][index];
        osc.connect(voiceGain);
        voiceGain.connect(ambientGain);
        osc.start();
        ambientNodes.push(osc, voiceGain);
      });
    } catch (err) {
      showToast('Background audio unavailable — check browser audio settings');
    }
  }

  function stopReadingAmbient() {
    chillSnd.pause();
    ambientNodes.forEach(node => {
      try { if (node.stop) node.stop(); } catch (err) {}
      try { node.disconnect(); } catch (err) {}
    });
    ambientNodes = [];
    if (ambientGain) {
      try { ambientGain.disconnect(); } catch (err) {}
      ambientGain = null;
    }
  }

  function updateReadingAmbientVolume() {
    if (ambientGain) ambientGain.gain.value = isMuted ? 0 : masterVol * 0.28;
    if (synthSirenGain) synthSirenGain.gain.value = masterVol * 0.04;
    if ((phase === 'countdown' || (phase === 'countdown')) && !isMuted) {
      // chillSnd.volume = Math.min(0.92, Math.max(0.45, masterVol * 5.2));
      chillSnd.volume = Math.min(1.0, masterVol * 2.5);
    }
  }

  // Intro Sequence matching the exact slides from the uploaded video
  const slides = [
    {
      header: "CRITICAL ALERT",
      kicker: "SYSTEM INCIDENT DETECTED",
      headline: "POWER GRID FAILURE",
      sub: "APEX COLD LOGISTICS",
      duration: 7000
    },
    {
      header: "CRITICAL ALERT",
      kicker: "FACILITY STATUS",
      headline: "PRIMARY WAREHOUSE",
      sub: "GRID POWER LOST",
      duration: 6500
    },
    {
      header: "CRITICAL ALERT",
      kicker: "NORMAL POWER RESTORATION",
      headline: "08 HOURS",
      sub: "UTILITY REPAIR ESTIMATE",
      duration: 6500
    },
    {
      header: "CRITICAL ALERT",
      kicker: "STANDBY GENERATOR CAPACITY",
      headline: "03 HOURS ONLY",
      sub: "CRITICAL 05-HOUR POWER DEFICIT",
      duration: 7000
    },
    {
      header: "CRITICAL ALERT",
      kicker: "REQUIRED STORAGE TEMPERATURE",
      headline: "-18°C",
      sub: "COLD CHAIN INTEGRITY THRESHOLD",
      duration: 6500
    },
    {
      header: "CRITICAL ALERT",
      kicker: "TOTAL EXPOSURE",
      headline: "₹12 CRORE",
      sub: "INVENTORY AT RISK",
      duration: 6500
    },
    {
      header: "CRITICAL ALERT",
      kicker: "IMMEDIATE FINANCIAL IMPACT",
      headline: "₹3 CRORE",
      sub: "POTENTIAL INVENTORY LOSS",
      duration: 7000
    }
  ];

  function formatTime(totalSec) {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
  }

  function setMinutes(m) {
    selectedMinutes = m;
    slider.value = m;
    durationLabel.textContent = formatTime(m * 60);
  }

  slider.addEventListener('input', (e) => {
    selectedMinutes = parseInt(e.target.value, 10);
    durationLabel.textContent = formatTime(selectedMinutes * 60);
  });

  const volSlider = document.getElementById('vol-slider');
  volSlider.addEventListener('input', () => {
    masterVol = volSlider.value / 100;
    document.getElementById('vol-label').textContent = volSlider.value + '%';
    updatePitch();
    applyEndVolumes();
    updateReadingAmbientVolume();
  });

  function startBroadcast() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx && !ambientContext) ambientContext = new AudioCtx();
      if (ambientContext && ambientContext.state === 'suspended') ambientContext.resume().catch(() => {});
    } catch (err) {}
    remainingSeconds = selectedMinutes * 60;
    countdownDisplay.textContent = formatTime(remainingSeconds);
    countdownDisplay.classList.remove('timer-critical');

    setupOverlay.style.display = 'none';
    redStrobe.classList.add('strobe-active');
    isPaused = false;
    document.getElementById('btn-pause').textContent = 'Pause';

    phase = 'intro';
    slideIndex = 0;
    finalDashboardEl.style.display = 'none';
    introSlideEl.style.display = 'block';

    introElapsedMs = 0;
    introTotalMs = slides.reduce((n, x) => n + x.duration, 0);
    document.body.classList.remove('final');
    startSirenLoop();
    clearTimeout(sirenStopTimer);
    sirenStopTimer = null;
    renderSlide();
  }

  function renderSlide() {
    if (phase !== 'intro') return;
    if (slideIndex >= slides.length) {
      enterFinalCountdownPhase();
      return;
    }

    const s = slides[slideIndex];
    // if (slideIndex === 2) {
    //   stopSirenLoop();
    //   if (!isMuted) startReadingAmbient();
    //   showToast('Opening siren stopped — background music started');
    // }
    mainAlertTitle.textContent = s.header;
    introSlideEl.innerHTML = `
      <div class="fade-in-up">
        <div class="slide-kicker">${s.kicker}</div>
        <div class="slide-headline">${s.headline}</div>
        <div class="slide-sub">${s.sub}</div>
      </div>
    `;

    slideTimeout = setTimeout(() => {
      if (!isPaused && phase === 'intro') {
        slideIndex++;
        renderSlide();
      }
    }, s.duration);
  }

  function enterFinalCountdownPhase() {
    clearTimeout(slideTimeout);
    phase = 'countdown';
    document.body.classList.add('final');
    stopSirenLoop();
    clearTimeout(sirenStopTimer);
    updatePitch();
    if (!isMuted) startReadingAmbient();
    mainAlertTitle.textContent = "EMERGENCY RESPONSE ACTIVATED";
    introSlideEl.style.display = 'none';
    finalDashboardEl.style.display = 'flex';
    finalDashboardEl.classList.add('fade-in-up');
    countdownDisplay.textContent = formatTime(remainingSeconds);

    clearInterval(timerInterval);
    timerInterval = setInterval(() => {
      if (isPaused || phase !== 'countdown') return;

      if (remainingSeconds > 0) {
        remainingSeconds--;
        countdownDisplay.textContent = formatTime(remainingSeconds);

        if (remainingSeconds <= 30) {
          countdownDisplay.classList.add('timer-critical');
        }
      } else {
        showTimeUp();
      }
    }, 1000);
  }

  function skipToFinal() {
    if (phase === 'intro') {
      enterFinalCountdownPhase();
    }
  }

  function togglePause() {
    if (phase !== 'intro' && phase !== 'countdown') return;
    isPaused = !isPaused;
    document.getElementById('btn-pause').textContent = isPaused ? 'Resume' : 'Pause';
    if (isPaused) {
      redStrobe.classList.remove('strobe-active');
      clearTimeout(slideTimeout);
      siren.pause();
      synthSirenNodes.forEach(node => {
        try { if (node.stop) node.stop(); } catch (err) {}
        try { node.disconnect(); } catch (err) {}
      });
      synthSirenNodes = [];
      synthSirenGain = null;
      stopReadingAmbient();
    } else {
      redStrobe.classList.add('strobe-active');
      if (phase === 'intro' && !isMuted) {
        const pr = siren.play();
        if (pr && pr.catch) pr.catch(() => startSyntheticSiren());
      }
      if (phase === 'countdown' && !isMuted) startReadingAmbient();
      if (phase === 'intro') {
        renderSlide();
      }
    }
  }

  function sirenBtnLabel() {
    document.getElementById('btn-mute').textContent = isMuted ? 'Start Sound' : 'Stop Sound';
  }

  // Stop / start the siren (starting again restarts it from the beginning)
  function toggleMute() {
    if (phase === 'setup') return;
    isMuted = !isMuted;
    sirenBtnLabel();
    if (phase === 'timeup' || phase === 'round2') {
      const a = phase === 'timeup' ? hornSnd : chillSnd;
      if (isMuted) a.pause(); else { a.currentTime = 0; playSnd(a); }
    } else if (isMuted) {
      siren.pause();
      synthSirenNodes.forEach(node => {
        try { if (node.stop) node.stop(); } catch (err) {}
        try { node.disconnect(); } catch (err) {}
      });
      synthSirenNodes = [];
      synthSirenGain = null;
      stopReadingAmbient();
    } else if (phase === 'intro') {
      siren.currentTime = 0;
      updatePitch();
      const pr = siren.play();
      if (pr && pr.catch) pr.catch(() => startSyntheticSiren());
    } else if (phase === 'countdown') {
      startReadingAmbient();
    }
  }

  function changeVolume(d) {
    masterVol = Math.min(1, Math.max(0.02, Math.round((masterVol + d) * 100) / 100));
    updatePitch(); applyEndVolumes(); updateReadingAmbientVolume();
    showToast('Volume ' + Math.round(masterVol * 100) + '%');
  }

  // +/- minutes on the running countdown
  function addMinutes(m) {
    const ended = phase === 'timeup' || phase === 'round2';
    if (phase !== 'countdown' && !ended) return;
    remainingSeconds = Math.max(0, remainingSeconds + m * 60);
    countdownDisplay.textContent = formatTime(remainingSeconds);
    if (remainingSeconds > 30) countdownDisplay.classList.remove('timer-critical');
    if (ended && remainingSeconds > 0) { resumeCountdownFromEnd(); }
    showToast((m > 0 ? '+' : '') + m + ' min');
  }

  function restartTimer() {
    const ended = phase === 'timeup' || phase === 'round2';
    if (phase !== 'countdown' && !ended) return;
    remainingSeconds = selectedMinutes * 60;
    countdownDisplay.classList.remove('timer-critical');
    mainAlertTitle.textContent = 'EMERGENCY RESPONSE ACTIVATED';
    if (ended) { resumeCountdownFromEnd(); } else { countdownDisplay.textContent = formatTime(remainingSeconds); }
    showToast('Timer restarted');
  }

  let toastTimer = null;
  function showToast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg; t.style.opacity = 1;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.style.opacity = 0; }, 1400);
  }

  function resetApp() {
    clearTimeout(slideTimeout);
    clearInterval(timerInterval);
    stopSirenLoop();
    clearTimeout(sirenStopTimer);
    stopReadingAmbient();
    leaveEndScreens();
    redStrobe.classList.remove('strobe-active');
    phase = 'setup';
    isMuted = false; sirenBtnLabel();
    document.body.classList.remove('final');
    countdownDisplay.classList.remove('timer-critical');
    mainAlertTitle.textContent = 'CRITICAL ALERT';
    setupOverlay.style.display = 'flex';
  }

  // Controls appear when the mouse moves, then fade out so the projector stays clean
  let hudTimer = null;
  const showHud = () => {
    document.body.classList.add('hud-show');
    clearTimeout(hudTimer);
    hudTimer = setTimeout(() => document.body.classList.remove('hud-show'), 4000);
  };
  document.addEventListener('mousemove', showHud);
  document.addEventListener('pointerdown', showHud);

  // Keyboard Shortcuts for Classroom Presenter
  document.addEventListener('keydown', (e) => {
    if (phase === 'setup') return;
    if (e.code === 'Space') {
      e.preventDefault();
      togglePause();
    } else if (e.key.toLowerCase() === 's') {
      skipToFinal();
    } else if (e.key.toLowerCase() === 'm' || e.key.toLowerCase() === 'x') {
      toggleMute();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault(); changeVolume(0.05);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault(); changeVolume(-0.05);
    } else if (e.key === '+' || e.key === '=') {
      addMinutes(1);
    } else if (e.key === '-') {
      addMinutes(-1);
    } else if (e.key.toLowerCase() === 'n') {
      nextScreen();
    } else if (e.key.toLowerCase() === 'b') {
      backScreen();
    } else if (e.key.toLowerCase() === 't') {
      restartTimer();
    } else if (e.key.toLowerCase() === 'r') {
      resetApp();
    }
  });
