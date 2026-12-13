/* MENNICA RESPONSIVE SCALE
 * Responsibility: scale the complete desktop composition as one canvas-like layout.
 * The reference design is 1920x1080 CSS px. Keep a readable floor; below it,
 * retain the full layout and let the document scroll instead of hiding content.
 * No component state or DOM is changed by this module.
 */
(() => {
    'use strict';

    const DESIGN_WIDTH = 1920;
    const DESIGN_HEIGHT = 1080;
    const MIN_SCALE = 0.55;
    const root = document.documentElement;
    let scheduled = false;
    let lastScale = '';

    function updateScale() {
        scheduled = false;

        const viewportWidth = Math.max(1, window.innerWidth || root.clientWidth);
        const viewportHeight = Math.max(1, window.innerHeight || root.clientHeight);
        const fitScale = Math.min(
            1,
            viewportWidth / DESIGN_WIDTH,
            viewportHeight / DESIGN_HEIGHT
        );
        const scale = Math.max(MIN_SCALE, fitScale);
        const value = scale.toFixed(4);

        if (value !== lastScale) {
            root.style.zoom = value;
            root.dataset.mennicaScale = 'active';
            root.style.setProperty('--mennica-page-scale', value);
            lastScale = value;
        }
    }

    function scheduleScale() {
        if (scheduled) return;
        scheduled = true;
        window.requestAnimationFrame(updateScale);
    }

    // Run before the first paint where possible, then react to viewport changes.
    updateScale();
    window.addEventListener('resize', scheduleScale, { passive: true });
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', scheduleScale, { passive: true });
    }
})();
