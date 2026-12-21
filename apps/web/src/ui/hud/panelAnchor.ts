/**
 * The building panel's element, registered by the panel so the world overlay can float it
 * above the selected building every frame (without re-rendering React).
 */
export const panelAnchor: { el: HTMLElement | null } = { el: null };
