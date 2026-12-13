/* MENNICA RESPONSIVE LAYOUT
 * Phase 1: let the desktop composition use the available width by tightening
 * outer spacing and widening the main workspace without moving its modules.
 * Phase 2: apply proportional page zoom only below the compact-fit threshold.
 *
 * Browser zoom is respected: DPR changes after initial load are normalized
 * against the initial DPR, so the responsive layer does not cancel user zoom.
 * This module never writes component sizes or their saved drag-resize state.
 */
(() => {
    'use strict';

    const FIT_WIDTH = 1280;
    const FIT_HEIGHT = 720;
    const MIN_SCALE = 0.55;
    const root = document.documentElement;
    const initialDpr = Math.max(1, window.devicePixelRatio || 1);
    let scheduled = false;
    let lastScale = '';

    function getEffectiveViewport() {
        // Desktop browser zoom changes innerWidth and devicePixelRatio together.
        // Normalize only the viewport calculation; leave the browser zoom intact.
        const currentDpr = Math.max(1, window.devicePixelRatio || initialDpr);
        const zoomRatio = currentDpr / initialDpr;
        return {
            width: Math.max(1, window.innerWidth * zoomRatio),
            height: Math.max(1, window.innerHeight * zoomRatio)
        };
    }

    function updateScale() {
        scheduled = false;
        const viewport = getEffectiveViewport();

        // Do not shrink the 1920x1080 reference design on ordinary laptop sizes.
        // The fluid CSS layer gets the first chance to reclaim whitespace.
        const fitScale = Math.min(
            1,
            viewport.width / FIT_WIDTH,
            viewport.height / FIT_HEIGHT
        );
        const scale = Math.max(MIN_SCALE, fitScale);
        const value = scale.toFixed(4);

        if (value !== lastScale) {
            root.style.zoom = value;
            root.dataset.mennicaScale = scale < 0.9999 ? 'scaled' : 'natural';
            root.style.setProperty('--mennica-page-scale', value);
            lastScale = value;
        }
    }

    function scheduleScale() {
        if (scheduled) return;
        scheduled = true;
        window.requestAnimationFrame(updateScale);
    }

    // Initial calculation plus viewport, orientation and visual viewport changes.
    updateScale();
    window.addEventListener('resize', scheduleScale, { passive: true });
    window.addEventListener('orientationchange', scheduleScale, { passive: true });
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', scheduleScale, { passive: true });
    }
})();
