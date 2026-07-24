export const SUBTYPE_THEMES = Object.freeze({
  'Light Spring': { page: '#FFF9EE', panel: '#FFF0D3', text: '#5E4938', muted: '#8A7668', accent: '#E59A55', border: '#E7CDA8', emphasis: '#FFF5E3' },
  'Bright Spring': { page: '#FFF8F0', panel: '#FFE3C4', text: '#553D37', muted: '#81665F', accent: '#F06D4F', border: '#F0BE9B', emphasis: '#FFEEE2' },
  'True Spring': { page: '#FFF8E8', panel: '#FDE7B8', text: '#5C4734', muted: '#806B58', accent: '#D88A32', border: '#DEB779', emphasis: '#FFF0CF' },
  'Warm Spring': { page: '#FFF7E9', panel: '#F6DFC0', text: '#594238', muted: '#7C6254', accent: '#C87C4B', border: '#D6B28F', emphasis: '#FBEBD9' },
  'Light Summer': { page: '#F8F8FC', panel: '#E9ECF7', text: '#43485D', muted: '#71768B', accent: '#8B8FBA', border: '#C9CEE0', emphasis: '#F1F2F9' },
  'Soft Summer': { page: '#F7F5F8', panel: '#E7E0EA', text: '#4F4856', muted: '#776E7C', accent: '#927F9B', border: '#CCC0D0', emphasis: '#F0EBF2' },
  'True Summer': { page: '#F5F8FC', panel: '#DDE8F3', text: '#3D4D60', muted: '#68798A', accent: '#6489AD', border: '#BDD0E2', emphasis: '#EAF1F8' },
  'Cool Summer': { page: '#F5F7FC', panel: '#DCE4F4', text: '#3C4563', muted: '#65708D', accent: '#6578B0', border: '#BBC8E2', emphasis: '#EAF0FA' },
  'Soft Autumn': { page: '#FAF7F0', panel: '#E9DFCC', text: '#554C3F', muted: '#796F61', accent: '#988363', border: '#CFC1A9', emphasis: '#F3EDE3' },
  'True Autumn': { page: '#FBF5EA', panel: '#E9D2AE', text: '#564231', muted: '#7A624D', accent: '#A66B39', border: '#D3B184', emphasis: '#F5E7D2' },
  'Dark Autumn': { page: '#F7F1E9', panel: '#DDC7AC', text: '#47392F', muted: '#6D5B4D', accent: '#76513B', border: '#BFA487', emphasis: '#EEE2D4' },
  'Warm Autumn': { page: '#FAF3E8', panel: '#E6C9A5', text: '#533D2E', muted: '#785B46', accent: '#A76032', border: '#D2A97E', emphasis: '#F3E3D0' },
  'Clear Winter': { page: '#F7F7FB', panel: '#E2E3F1', text: '#2F3047', muted: '#62647C', accent: '#5A5DA8', border: '#C4C6DD', emphasis: '#EDEEF7' },
  'True Winter': { page: '#F6F7FA', panel: '#DEE2EA', text: '#292E3B', muted: '#586575', accent: '#3D5B91', border: '#BFC7D3', emphasis: '#EBEFF4' },
  'Dark Winter': { page: '#F5F3F6', panel: '#DDD6E0', text: '#302A36', muted: '#625767', accent: '#59445F', border: '#BFB3C3', emphasis: '#ECE7EE' },
  'Cool Winter': { page: '#F4F7FB', panel: '#DCE5F0', text: '#2C394A', muted: '#586A7C', accent: '#456C99', border: '#BCCBDB', emphasis: '#E9F0F7' },
});

const FALLBACK_THEME = Object.freeze({
  page: '#F7F5F3',
  panel: '#EEE9E6',
  text: '#3F3935',
  muted: '#716864',
  accent: '#716864',
  border: '#D5CCC7',
  emphasis: '#F4EFEB',
});

export function getResultTheme(type) {
  return SUBTYPE_THEMES[type] ?? FALLBACK_THEME;
}

function relativeLuminance(hex) {
  const channels = hex.match(/[0-9A-F]{2}/gi).map(channel => {
    const value = Number.parseInt(channel, 16) / 255;
    return value <= 0.04045
      ? value / 12.92
      : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export function getContrastRatio(foreground, background) {
  const foregroundLuminance = relativeLuminance(foreground);
  const backgroundLuminance = relativeLuminance(background);
  const lighter = Math.max(foregroundLuminance, backgroundLuminance);
  const darker = Math.min(foregroundLuminance, backgroundLuminance);
  return (lighter + 0.05) / (darker + 0.05);
}

export function applyResultTheme(element, type) {
  const theme = getResultTheme(type);
  for (const [token, value] of Object.entries(theme)) {
    element.style.setProperty(`--report-${token}`, value);
  }
}
