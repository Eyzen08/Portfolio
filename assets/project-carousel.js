const AUTOPLAY_SPEED = 45;
const MANUAL_SCROLL_DURATION = 480;

export function initProjectCarousel() {
  const carousels = [...document.querySelectorAll('[data-project-carousel]')];
  if (!carousels.length) return;

  const root = document.documentElement;
  const states = [];
  for (const carousel of carousels) {
    const track = carousel.querySelector('[data-project-carousel-track]');
    const previous = carousel.querySelector('[data-project-carousel-prev]');
    const next = carousel.querySelector('[data-project-carousel-next]');
    if (!track || !previous || !next) continue;

    const cards = [...track.querySelectorAll('[data-project-preview]')];
    const previousCopy = track.querySelector('[data-project-carousel-copy="previous"]');
    const nextCopies = [...track.querySelectorAll('[data-project-carousel-copy="next"]')];
    if (!cards.length || !previousCopy || nextCopies.length !== cards.length) continue;

    const allCards = [previousCopy, ...cards, ...nextCopies];
    track.dataset.loop = 'true';
    let cycleStart = 0;
    let cycleWidth = 0;
    let frameId = null;
    let lastFrameTime = null;
    let tween = null;
    let dragPointer = null;
    let dragCaptured = false;
    let dragStartX = 0;
    let dragStartScroll = 0;
    let dragged = false;
    let touchStartX = null;
    let suppressClick = false;
    let measured = false;
    const pauses = new Set();
    const centeredLeft = card => {
      const bounds = card.getBoundingClientRect();
      return track.scrollLeft + bounds.left - track.getBoundingClientRect().left - (track.clientWidth - bounds.width) / 2;
    };
    const isPaused = () => pauses.size > 0 || document.hidden || root.dataset.motion === 'reduced' || root.classList.contains('preview-open');
    const canMove = () => cards.length > 1 && cycleWidth > track.clientWidth;
    const normalize = () => {
      if (cycleWidth <= 0) return;
      while (track.scrollLeft < cycleStart) track.scrollLeft += cycleWidth;
      while (track.scrollLeft >= cycleStart + cycleWidth) track.scrollLeft -= cycleWidth;
    };
    const updateControls = () => {
      carousel.hidden = cards.length === 0;
      const available = canMove();
      previous.setAttribute('aria-disabled', String(!available));
      next.setAttribute('aria-disabled', String(!available));
    };
    const nearestIndex = list => list.reduce((nearest, card, index) =>
      Math.abs(centeredLeft(card) - track.scrollLeft) < Math.abs(centeredLeft(list[nearest]) - track.scrollLeft) ? index : nearest, 0);
    const ensureFrame = () => {
      if (frameId === null && typeof requestAnimationFrame === 'function') frameId = requestAnimationFrame(tick);
    };
    const cancelFrame = () => {
      if (frameId !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frameId);
      frameId = null;
      lastFrameTime = null;
    };
    const syncMotion = () => {
      if (tween || (!isPaused() && canMove())) ensureFrame();
      else cancelFrame();
    };
    const setPause = (reason, paused) => {
      if (paused) pauses.add(reason);
      else pauses.delete(reason);
      syncMotion();
    };
    const finishTween = now => {
      track.scrollLeft = tween.to;
      normalize();
      tween = null;
      pauses.delete('manual');
      lastFrameTime = now;
      updateControls();
    };
    function tick(now) {
      frameId = null;
      if (tween) {
        if (tween.startTime === null) tween.startTime = now;
        const progress = Math.min(1, (now - tween.startTime) / MANUAL_SCROLL_DURATION);
        const eased = 1 - Math.pow(1 - progress, 3);
        track.scrollLeft = tween.from + (tween.to - tween.from) * eased;
        if (progress === 1) finishTween(now);
      } else if (isPaused() || !canMove()) {
        lastFrameTime = null;
        return;
      } else {
        if (lastFrameTime !== null) {
          const elapsed = Math.min(50, Math.max(0, now - lastFrameTime));
          track.scrollLeft += elapsed * AUTOPLAY_SPEED / 1000;
          normalize();
        }
        lastFrameTime = now;
      }
      if (tween || (!isPaused() && canMove())) frameId = requestAnimationFrame(tick);
    }
    const animateTo = target => {
      if (tween || !Number.isFinite(target)) return;
      const from = track.scrollLeft;
      if (Math.abs(target - from) < 1) return;
      tween = { from, to: target, startTime: null };
      pauses.add('manual');
      syncMotion();
    };
    const moveBy = step => {
      if (cards.length < 2 || tween) return;
      const target = allCards[nearestIndex(allCards) + step];
      if (target) animateTo(centeredLeft(target));
    };
    const moveTo = card => animateTo(centeredLeft(card));
    const measure = () => {
      const index = measured ? Number(allCards[nearestIndex(allCards)].dataset.projectIndex) : 0;
      cycleStart = centeredLeft(cards[0]);
      cycleWidth = centeredLeft(nextCopies[0]) - cycleStart;
      if (cycleWidth <= 1) return;
      track.scrollLeft = centeredLeft(cards[Math.max(0, Math.min(cards.length - 1, index))]);
      normalize();
      measured = true;
      updateControls();
      syncMotion();
    };

    previous.addEventListener('click', () => moveBy(-1));
    next.addEventListener('click', () => moveBy(1));
    track.addEventListener('scroll', () => {
      if (!tween && dragPointer === null) normalize();
      updateControls();
    }, { passive: true });
    track.addEventListener('keydown', event => {
      if (event.target !== track) return;
      if (event.key === 'ArrowLeft') { event.preventDefault(); moveBy(-1); }
      else if (event.key === 'ArrowRight') { event.preventDefault(); moveBy(1); }
      else if (event.key === 'Home') { event.preventDefault(); moveTo(cards[0]); }
      else if (event.key === 'End') { event.preventDefault(); moveTo(cards[cards.length - 1]); }
    });
    carousel.addEventListener('focusin', () => setPause('focus', true));
    carousel.addEventListener('focusout', event => {
      if (!carousel.contains(event.relatedTarget)) setPause('focus', false);
    });
    track.addEventListener('pointerdown', event => {
      if (event.pointerType === 'mouse') {
        if (event.button !== 0) return;
        dragPointer = event.pointerId;
        dragCaptured = false;
        dragStartX = event.clientX;
        dragStartScroll = track.scrollLeft;
        dragged = false;
      }
      tween = null;
      pauses.delete('manual');
      track.classList.add('is-dragging');
      setPause('drag', true);
    });
    track.addEventListener('pointermove', event => {
      if (dragPointer !== event.pointerId) return;
      const distance = event.clientX - dragStartX;
      if (Math.abs(distance) > 5) {
        dragged = true;
        if (!dragCaptured) {
          track.setPointerCapture?.(event.pointerId);
          dragCaptured = true;
        }
        track.scrollLeft = dragStartScroll - distance;
        event.preventDefault();
      }
    });
    const endDrag = event => {
      if (dragPointer !== null && event.pointerId !== dragPointer) return;
      if (dragCaptured) track.releasePointerCapture?.(dragPointer);
      dragPointer = null;
      dragCaptured = false;
      track.classList.remove('is-dragging');
      normalize();
      setPause('drag', false);
      if (dragged) {
        suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 0);
      }
      dragged = false;
    };
    track.addEventListener('pointerup', endDrag);
    track.addEventListener('pointercancel', endDrag);
    document.addEventListener('pointerup', event => {
      if (dragPointer !== null && event.pointerId === dragPointer) endDrag(event);
    });
    document.addEventListener('pointercancel', event => {
      if (dragPointer !== null && event.pointerId === dragPointer) endDrag(event);
    });
    track.addEventListener('touchstart', event => {
      touchStartX = event.touches[0]?.clientX ?? null;
      dragged = false;
      tween = null;
      pauses.delete('manual');
      track.classList.add('is-dragging');
      setPause('touch', true);
    }, { passive: true });
    track.addEventListener('touchmove', event => {
      const currentX = event.touches[0]?.clientX;
      if (touchStartX !== null && currentX !== undefined && Math.abs(currentX - touchStartX) > 8) dragged = true;
    }, { passive: true });
    const endTouch = () => {
      track.classList.remove('is-dragging');
      normalize();
      setPause('touch', false);
      if (dragged) {
        suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 0);
      }
      touchStartX = null;
      dragged = false;
    };
    track.addEventListener('touchend', endTouch, { passive: true });
    track.addEventListener('touchcancel', endTouch, { passive: true });
    track.addEventListener('click', event => {
      if (!suppressClick) return;
      suppressClick = false;
      event.preventDefault();
      event.stopPropagation();
    }, true);
    track.addEventListener('dragstart', event => event.preventDefault());

    if (typeof ResizeObserver === 'function') new ResizeObserver(measure).observe(track);
    measure();
    states.push({ syncMotion });
  }

  const syncStates = () => states.forEach(state => state.syncMotion());
  document.addEventListener('visibilitychange', syncStates);
  document.addEventListener('motionchange', syncStates);
  if (typeof MutationObserver === 'function') {
    new MutationObserver(syncStates).observe(root, { attributes: true, attributeFilter: ['class'] });
  }
}
