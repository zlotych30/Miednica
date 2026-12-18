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
    const initialDpr = window.devicePixelRatio || 1;
    let framePending = false;
    let lastAppliedState = '';

    function getEffectiveViewport() {
        // Desktop browser zoom changes innerWidth and devicePixelRatio together.
        // Normalize that pair so this controller does not undo the user's zoom.
        const currentDpr = window.devicePixelRatio || initialDpr;
        const zoomRatio = currentDpr / initialDpr;

        return {
            width: Math.max(1, Math.min(window.innerWidth * zoomRatio, window.screen.width || window.innerWidth)),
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
        // Screen dimensions are CSS pixels on desktop; DPR also covers OS scaling.
        // Check both representations, preferring the native CSS screen size.
        const sw = window.screen.width || viewport.width;
        const sh = window.screen.height || viewport.height;
        const matches = (w,h,targetW,targetH) => Math.abs(w-targetW)<=32 && Math.abs(h-targetH)<=24;
        const nativeQhd = matches(sw,sh,2560,1440);
        const nativeFhd = matches(sw,sh,1920,1080);
        const physicalQhd = matches(sw*initialDpr,sh*initialDpr,2560,1440);
        const physicalFhd = matches(sw*initialDpr,sh*initialDpr,1920,1080);
        const qhdMonitor = nativeQhd || physicalQhd;
        const fhdMonitor = !qhdMonitor && (nativeFhd || physicalFhd);
        const desktopReference = fhdMonitor || qhdMonitor || viewport.width >= DESKTOP_MIN_WIDTH;
        const fitScale = desktopReference ? DESKTOP_REFERENCE_ZOOM * (fhdMonitor ? Math.min(1920, viewport.width * 1920/sw) : viewport.width) / DESKTOP_REFERENCE_WIDTH : calculateFit(viewport);
        const wideDesktop = qhdMonitor || viewport.width >= DESKTOP_REFERENCE_WIDTH ||
            (sw >= 2500 && viewport.width >= 2400);
        const scale = wideDesktop ? 1 : Math.max(MIN_SCALE, fitScale * (fhdMonitor ? FULL_HD_SCALE_FACTOR : 1));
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
