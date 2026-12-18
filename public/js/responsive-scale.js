/* MENNICA RESPONSIVE LAYOUT
 * Two-stage fit controller for the existing desktop composition.
 *
 * Stage 1 lives in responsive-scale.css: fluid spacing and available-width
 * rules run before this controller reduces the page.
 * Stage 2 applies one proportional page scale only when the 1280x720 compact
 * layout no longer fits. At the minimum scale, overflow becomes scrollable;
 * content is never hidden by this controller.
 *
 * Browser zoom is intentionally normalized out of the controller's scale
 * calculation. The browser remains in control of user zoom; this layer must
 * not counteract a user's 125%/150% zoom by shrinking the page a second time.
 * The component modules retain ownership of their own drag-resize dimensions.
 */
(() => {
    'use strict';

    const COMPACT_LAYOUT = Object.freeze({ width: 1280, height: 720 });
    const MIN_SCALE = 0.55;
    const DESKTOP_REFERENCE_WIDTH = 2560;
    const DESKTOP_REFERENCE_ZOOM = 1.2;
    const DESKTOP_MIN_WIDTH = 1920;
    // Full HD: reproduce 80% of the previous page magnification.
    const FULL_HD_SCALE_FACTOR = 0.8;
    const root = document.documentElement;
    const initialDpr = Math.max(1, window.devicePixelRatio || 1);
    let framePending = false;
    let lastAppliedState = '';

    function getEffectiveViewport() {
        // Desktop browser zoom changes innerWidth and devicePixelRatio together.
        // Normalize that pair so this controller does not undo the user's zoom.
        const currentDpr = Math.max(1, window.devicePixelRatio || initialDpr);
        const zoomRatio = currentDpr / initialDpr;

        return {
            width: Math.max(1, Math.min(window.innerWidth, window.screen.width || window.innerWidth) * zoomRatio),
            height: Math.max(1, window.innerHeight * zoomRatio)
        };
    }

    function calculateFit(viewport) {
        return Math.min(
            1,
            viewport.width / COMPACT_LAYOUT.width,
            viewport.height / COMPACT_LAYOUT.height
        );
    }

    function applyScale() {
        framePending = false;

        const viewport = getEffectiveViewport();
        const desktopReference = viewport.width >= DESKTOP_MIN_WIDTH;
        const fitScale = desktopReference ? DESKTOP_REFERENCE_ZOOM * viewport.width / DESKTOP_REFERENCE_WIDTH : calculateFit(viewport);
        // Wide desktop uses native layout dimensions instead of magnifying the render tree.
        const wideDesktop = viewport.width >= DESKTOP_REFERENCE_WIDTH ||
            (window.screen.width >= 2500 && viewport.width >= 2400);
        const scale = wideDesktop ? 1 : Math.max(MIN_SCALE, fitScale * (desktopReference ? FULL_HD_SCALE_FACTOR : 1));
        const mode = desktopReference ? 'desktop-reference' : fitScale >= 0.9999
            ? 'natural'
            : fitScale < MIN_SCALE
                ? 'scroll'
                : 'scaled';
        const scaleValue = scale.toFixed(4);
        const profile = wideDesktop ? '1440p' : desktopReference ? '1080p' : 'compact';
        const state = mode + ':' + scaleValue + ':' + profile;

        if (state === lastAppliedState) return;

        if (wideDesktop) root.style.removeProperty('zoom');
        else root.style.zoom = scaleValue;
        root.style.setProperty('--mennica-page-scale', scaleValue);
        root.dataset.mennicaLayoutProfile = profile;
        root.dataset.mennicaScale = mode;
        root.dataset.mennicaScaleMode = mode;
        lastAppliedState = state;
    }

    function scheduleScale() {
        if (framePending) return;
        framePending = true;
        window.requestAnimationFrame(applyScale);
    }

    // Run before first paint where possible, then react to viewport changes.
    applyScale();
    window.addEventListener('resize', scheduleScale, { passive: true });
    window.addEventListener('orientationchange', scheduleScale, { passive: true });
    window.addEventListener('pageshow', scheduleScale, { passive: true });

    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', scheduleScale, { passive: true });
    }
})();
