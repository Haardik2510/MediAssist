(() => {
  'use strict';

  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let prefersReduced = motionQuery.matches;

  /* ========================================================================
     EFFECT 1: CLICK PATH REVEAL
     ======================================================================== */
  const cover = document.getElementById('intro-cover');
  const enterBtn = document.getElementById('enter-btn');
  const mainHeading = document.getElementById('main-heading');
  let hasRevealed = false;

  function buildSlitPolygon(topPct, bottomPct) {
    const t = Math.max(0, Math.min(100, topPct)).toFixed(3);
    const b = Math.max(0, Math.min(100, bottomPct)).toFixed(3);
    return (
      `polygon(evenodd, ` +
      `0% 0%, 100% 0%, 100% 100%, 0% 100%, 0% 0%, ` +
      `0% ${t}%, 100% ${t}%, 100% ${b}%, 0% ${b}%, 0% ${t}%)`
    );
  }

  function finishReveal() {
    if (cover && cover.parentNode) {
      cover.remove();
    }
    if (mainHeading) {
      mainHeading.focus({ preventScroll: true });
    }
  }

  function triggerReveal(originY) {
    if (hasRevealed || !cover) return;
    hasRevealed = true;
    window.removeEventListener('keydown', onCoverKeydown);

    if (prefersReduced) {
      cover.style.opacity = '0';
      window.setTimeout(finishReveal, 160);
      return;
    }

    const vh = window.innerHeight || 1;
    const rawPct = typeof originY === 'number' ? (originY / vh) * 100 : 50;
    const originPct = Math.max(1, Math.min(99, rawPct));

    const lineTop = Math.max(0, originPct - 0.5);
    const lineBottom = Math.min(100, originPct + 0.5);
    const bandTop = Math.max(0, originPct - 15);
    const bandBottom = Math.min(100, originPct + 15);

    cover.classList.add('is-revealing');

    const anim = cover.animate(
      [
        { clipPath: buildSlitPolygon(lineTop, lineBottom), offset: 0 },
        { clipPath: buildSlitPolygon(bandTop, bandBottom), offset: 0.36 },
        { clipPath: buildSlitPolygon(0, 100), offset: 1 }
      ],
      {
        duration: 900,
        easing: 'cubic-bezier(0.76, 0, 0.24, 1)',
        fill: 'forwards'
      }
    );

    let done = false;
    const completeOnce = () => {
      if (done) return;
      done = true;
      finishReveal();
    };

    anim.onfinish = completeOnce;
    window.setTimeout(completeOnce, 960);
  }

  function getButtonCenterY() {
    if (!enterBtn) return window.innerHeight * 0.5;
    const rect = enterBtn.getBoundingClientRect();
    return rect.top + rect.height * 0.5;
  }

  function onCoverKeydown(e) {
    if (hasRevealed || !cover) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      triggerReveal(getButtonCenterY());
    }
  }

  if (cover) {
    if (enterBtn) {
      enterBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const y = e.detail > 0 ? e.clientY : getButtonCenterY();
        triggerReveal(y);
      });
    }

    cover.addEventListener('click', (e) => {
      const y = e.detail > 0 ? e.clientY : getButtonCenterY();
      triggerReveal(y);
    });

    window.addEventListener('keydown', onCoverKeydown);
  }

  /* ========================================================================
     EFFECT 2: MAC GENIE SCROLL (24 HORIZONTAL STRIPS + DAMPED SPRING)
     ======================================================================== */
  const STRIP_COUNT = 24;
  const MAX_PINCH = 0.28;
  const VELOCITY_GAIN = 0.14;
  const STIFFNESS = 190;
  const DAMPING = 17;

  const featuresSection = document.getElementById('features');
  const cardsStack = document.getElementById('cards-stack');
  const cardEls = cardsStack ? Array.from(cardsStack.querySelectorAll('.genie-card')) : [];

  const curveFactors = Array.from({ length: STRIP_COUNT }, (_, i) => {
    const t = i / (STRIP_COUNT - 1);
    return t * t * (3 - 2 * t);
  });

  let cardModels = [];
  let isSectionVisible = true;
  let rafId = null;
  let lastFrameTime = 0;
  let lastScrollY = window.scrollY;
  let lastScrollTime = 0;
  let targetPinch = 0;
  let pinch = 0;
  let springVelocity = 0;

  function destroyStrips() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (cardsStack) {
      cardsStack.classList.remove('is-animating');
    }
    for (const card of cardEls) {
      card.classList.remove('has-strips');
      const existing = card.querySelector('.genie-strips');
      if (existing) existing.remove();
    }
    cardModels = [];
    pinch = 0;
    springVelocity = 0;
    targetPinch = 0;
  }

  function buildStrips() {
    destroyStrips();
    if (prefersReduced || !cardsStack || cardEls.length === 0) return;

    cardModels = cardEls.map((card) => {
      const semantic = card.querySelector('.card-semantic');
      const width = semantic.offsetWidth;
      const height = semantic.offsetHeight;
      const stripHeight = height / STRIP_COUNT;

      const stripsContainer = document.createElement('div');
      stripsContainer.className = 'genie-strips';
      stripsContainer.setAttribute('aria-hidden', 'true');

      const strips = [];
      for (let i = 0; i < STRIP_COUNT; i++) {
        const strip = document.createElement('div');
        strip.className = 'genie-strip';
        strip.style.height = `${stripHeight}px`;

        const inner = semantic.cloneNode(true);
        inner.className = 'card-semantic genie-strip-inner';
        inner.setAttribute('aria-hidden', 'true');
        inner.style.height = `${height}px`;
        inner.style.transform = `translate3d(0, ${-i * stripHeight}px, 0)`;

        strip.appendChild(inner);
        stripsContainer.appendChild(strip);
        strips.push(strip);
      }

      card.appendChild(stripsContainer);
      card.classList.add('has-strips');

      return { card, width, strips };
    });
  }

  function applyPinch(p) {
    if (p <= 0.0001) {
      for (const model of cardModels) {
        for (let i = 0; i < STRIP_COUNT; i++) {
          model.strips[i].style.transform = 'none';
        }
      }
      return;
    }

    for (const model of cardModels) {
      const w = model.width;
      for (let i = 0; i < STRIP_COUNT; i++) {
        const sx = 1 - p * curveFactors[i];
        const tx = (1 - sx) * w * 0.5;
        model.strips[i].style.transform = `translate3d(${tx.toFixed(2)}px, 0, 0) scaleX(${sx.toFixed(4)})`;
      }
    }
  }

  function stopLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (cardsStack) {
      cardsStack.classList.remove('is-animating');
    }
  }

  function tick(now) {
    if (prefersReduced || document.hidden || !isSectionVisible) {
      stopLoop();
      return;
    }

    const dt = lastFrameTime ? Math.min(0.032, (now - lastFrameTime) / 1000) : 0.016;
    lastFrameTime = now;

    if (now - lastScrollTime > 45) {
      targetPinch = 0;
    }

    const force = STIFFNESS * (targetPinch - pinch);
    const dampingForce = -DAMPING * springVelocity;
    springVelocity += (force + dampingForce) * dt;
    pinch += springVelocity * dt;

    if (pinch < 0) {
      pinch = 0;
      if (springVelocity < 0) springVelocity = 0;
    }

    applyPinch(pinch);

    if (targetPinch === 0 && pinch < 0.0005 && Math.abs(springVelocity) < 0.0005) {
      pinch = 0;
      springVelocity = 0;
      applyPinch(0);
      stopLoop();
      return;
    }

    rafId = requestAnimationFrame(tick);
  }

  function ensureLoopRunning() {
    if (prefersReduced || document.hidden || !isSectionVisible || cardModels.length === 0) return;
    if (rafId === null) {
      if (cardsStack) cardsStack.classList.add('is-animating');
      lastFrameTime = performance.now();
      rafId = requestAnimationFrame(tick);
    }
  }

  function onScroll() {
    if (prefersReduced || !isSectionVisible || document.hidden) return;
    const now = performance.now();
    const currentY = window.scrollY;
    const dt = Math.max(1, now - lastScrollTime);
    const vel = Math.abs(currentY - lastScrollY) / dt;

    lastScrollY = currentY;
    lastScrollTime = now;

    targetPinch = Math.min(MAX_PINCH, vel * VELOCITY_GAIN);
    ensureLoopRunning();
  }

  if (featuresSection && 'IntersectionObserver' in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          isSectionVisible = entry.isIntersecting;
          if (!isSectionVisible) {
            stopLoop();
          }
        }
      },
      { threshold: 0 }
    );
    observer.observe(featuresSection);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopLoop();
    }
  });

  window.addEventListener('scroll', onScroll, { passive: true });

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    if (prefersReduced) return;
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      buildStrips();
      applyPinch(pinch);
    }, 120);
  });

  motionQuery.addEventListener('change', (e) => {
    prefersReduced = e.matches;
    if (prefersReduced) {
      destroyStrips();
    } else {
      buildStrips();
    }
  });

  buildStrips();
})();
