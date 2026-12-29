/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 */

import { css } from "./vendor/lit/lit-element.js";

/* ── Layout & Cards ── */
export const layoutStyles = css`
  :host {
    display: block;
    /* Bez height: 100% — zakładka leży pod paskiem zakładek i pełna
       wysokość dokładała o ten pasek za dużo przewijania. */
    background: var(--primary-background-color);
    color: var(--primary-text-color);
  }

  .card {
    background: var(--card-background-color);
    border-radius: 16px;
    border: 1px solid var(--divider-color);
    margin-bottom: 16px;
    overflow: hidden;
    border-radius: var(--ha-card-border-radius, 12px);
  }

  .card-header {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 16px 20px;
    border-bottom: 1px solid var(--divider-color);
  }

  .card-body {
    padding: 16px 20px;
  }

  .section-title {
    font-size: 16px;
    font-weight: 600;
    color: var(--primary-color);
    margin-bottom: 12px;
  }

  .metrics-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: 12px;
  }

  .metric-item {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .metric-label {
    font-size: 12px;
    color: var(--secondary-text-color);
  }

  .metric-value {
    font-size: 18px;
    font-weight: 600;
  }
`;

/* ── Empty States ── */
export const emptyStateStyles = css`
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 48px 16px;
    color: var(--secondary-text-color);
  }

  .empty-state ha-icon {
    --mdc-icon-size: 48px;
    margin-bottom: 16px;
    opacity: 0.5;
  }
`;

/* ── Form Fields ── */
export const formStyles = css`
  .form-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
  }

  .form-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .form-field label {
    font-size: 14px;
    font-weight: 600;
    color: var(--primary-text-color);
  }

  .form-field .description {
    font-size: 11px;
    color: var(--secondary-text-color);
    opacity: 0.8;
    margin-top: 2px;
  }

  .form-field input,
  .form-field select {
    padding: 12px 16px;
    border: 1px solid var(--divider-color);
    border-radius: 18px;
    background: var(--primary-background-color);
    color: var(--primary-text-color);
    font-size: 14px;
    outline: none;
  }

  .form-field input:focus,
  .form-field select:focus {
    border-color: var(--primary-color);
  }

  .toggle-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 0;
  }

  .toggle-row .toggle-label {
    font-size: 14px;
  }

  .toggle-row .toggle-description {
    font-size: 12px;
    color: var(--secondary-text-color);
  }

  .toggle-switch {
    position: relative;
    width: 44px;
    height: 24px;
    flex-shrink: 0;
  }

  .toggle-switch input {
    opacity: 0;
    width: 0;
    height: 0;
  }

  .toggle-slider {
    position: absolute;
    cursor: pointer;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background: var(--divider-color);
    border-radius: 24px;
    transition: 0.2s;
  }

  .toggle-slider:before {
    content: "";
    position: absolute;
    height: 18px;
    width: 18px;
    left: 3px;
    bottom: 3px;
    background: white;
    border-radius: 50%;
    transition: 0.2s;
  }

  .toggle-switch input:checked + .toggle-slider {
    background: var(--primary-color);
  }

  .toggle-switch input:checked + .toggle-slider:before {
    transform: translateX(20px);
  }
`;

/* ── Dialog ── */
export const dialogStyles = css`
  .dialog-backdrop {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background: rgba(0, 0, 0, 0.5);
    z-index: 100;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .dialog-card {
    background: var(--card-background-color);
    border-radius: 12px;
    width: 90%;
    max-width: 560px;
    max-height: 85vh;
    overflow-y: auto;
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.3);
  }

  .dialog-header {
    display: flex;
    align-items: center;
    padding: 16px 20px;
    border-bottom: 1px solid var(--divider-color);
  }

  .dialog-title {
    flex: 1;
    font-size: 18px;
    font-weight: 600;
  }

  .dialog-close {
    background: none;
    border: none;
    font-size: 24px;
    cursor: pointer;
    color: var(--secondary-text-color);
    padding: 4px 8px;
    line-height: 1;
  }

  .dialog-close:hover {
    color: var(--primary-text-color);
  }

  .dialog-body {
    padding: 0;
  }

  .dialog-section {
    padding: 16px 20px;
  }

  .dialog-section + .dialog-section {
    border-top: 1px solid var(--divider-color);
  }

  .dialog-actions {
    display: flex;
    gap: 8px;
    padding: 16px 20px;
    border-top: 1px solid var(--divider-color);
    flex-wrap: wrap;
  }

  .action-btn {
    padding: 8px 16px;
    border: none;
    border-radius: 8px;
    cursor: pointer;
    font-size: 13px;
    font-weight: 500;
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .action-btn.primary {
    background: var(--primary-color);
    color: var(--text-primary-color);
  }

  .action-btn.secondary {
    background: var(--secondary-background-color);
    color: var(--primary-text-color);
  }

  .action-btn.danger {
    background: #f44336;
    color: white;
  }

  .action-btn:hover {
    opacity: 0.85;
  }

  .action-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .action-feedback {
    padding: 8px 16px;
    font-size: 13px;
    color: var(--primary-color);
    font-weight: 500;
    display: flex;
    align-items: center;
  }
`;

/* ── Save Bar ── */
export const saveBarStyles = css`
  .save-bar {
    position: sticky;
    bottom: 0;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    padding: 12px 20px;
    background: var(--card-background-color);
    border-top: 1px solid var(--divider-color);
    box-shadow: 0 -2px 8px rgba(0, 0, 0, 0.1);
    z-index: 10;
  }

  .save-bar .save-label {
    flex: 1;
    font-size: 13px;
    color: var(--secondary-text-color);
  }
`;

/* ── Settings Layout ── */
export const settingsStyles = css`
  .settings-layout {
    display: flex;
    gap: 16px;
    height: var(--mtsw-tab-height, calc(100vh - 105px));
  }

  .settings-nav {
    width: 220px;
    flex-shrink: 0;
    overflow-y: auto;
  }

  .settings-nav-group {
    margin-bottom: 16px;
  }

  .settings-nav-header {
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    color: var(--secondary-text-color);
    letter-spacing: 0.5px;
    padding: 8px 12px 4px;
  }

  .settings-nav-item {
    padding: 8px 12px;
    cursor: pointer;
    border-radius: 8px;
    margin-bottom: 2px;
    font-size: 14px;
    transition: background 0.15s;
    color: var(--primary-text-color);
  }

  .settings-nav-item:hover {
    background: var(--secondary-background-color);
  }

  .settings-nav-item.active {
    background: var(--primary-color);
    color: var(--text-primary-color);
  }

  .settings-content {
    flex: 1;
    overflow-y: auto;
    min-width: 0;
  }

  .settings-panel-header {
    padding: 4px 16px 10px;
  }

  .settings-panel-header h3 {
    margin: 0 0 4px;
    font-size: 22px;
    font-weight: 700;
  }

  .settings-panel-header p {
    margin: 0;
    font-size: 13px;
    color: var(--secondary-text-color);
  }

  .settings-panel-body {
    padding: 16px;
    background: var(--card-background-color);
    border-radius: 22px;
  }

  .gen-btn {
    border-radius: 24px !important;
    border: 1px solid var(--primary-color) !important;
    color: var(--primary-color);
    background: none;
    cursor: pointer;
    margin: 0 8px 8px 0;
    padding: 10px 18px !important;
    font-weight: 600;
  }

  .settings-section + .settings-section {
    margin-top: 24px;
    padding-top: 24px;
    border-top: 1px solid var(--divider-color);
  }

  @media (max-width: 600px) {
    .settings-layout {
      flex-direction: column;
      height: auto;
    }
    .settings-nav {
      width: auto;
      flex-shrink: 0;
      overflow-x: auto;
      overflow-y: hidden;
      display: flex;
      gap: 4px;
      padding-bottom: 8px;
      border-bottom: 1px solid var(--divider-color);
    }
    .settings-nav-group {
      display: flex;
      gap: 4px;
      margin-bottom: 0;
      flex-shrink: 0;
    }
    .settings-nav-header {
      display: none;
    }
    .settings-nav-item {
      white-space: nowrap;
      padding: 6px 12px;
      font-size: 13px;
      margin-bottom: 0;
      flex-shrink: 0;
    }
    .settings-content {
      overflow-y: visible;
    }
    .settings-panel-body {
      padding: 12px;
    }
  }
`;

/* ── Badges ── */
export const badgeStyles = css`
  .badge {
    display: inline-block;
    padding: 2px 8px;
    border-radius: 10px;
    font-size: 11px;
    font-weight: 600;
  }

  .badge.primary {
    background: var(--primary-color);
    color: var(--text-primary-color);
  }

  .badge.secondary {
    background: var(--secondary-background-color);
    color: var(--secondary-text-color);
  }

  .badge.success {
    background: #4caf50;
    color: white;
  }

  .badge.warning {
    background: #ff9800;
    color: white;
  }

  .badge.danger {
    background: #f44336;
    color: white;
  }
`;

/* ── Channel Editor ── */
export const channelStyles = css`
  .channel-card {
    border: 1px solid var(--divider-color);
    border-radius: 18px;
    margin-bottom: 10px;
    box-shadow: 0 3px 10px rgba(0, 0, 0, 0.3);
    overflow: hidden;
  }

  .channel-card-header {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 14px;
    cursor: pointer;
    user-select: none;
  }

  .channel-card-header:hover {
    background: var(--secondary-background-color);
  }

  .channel-index { flex: none; min-width: 40px; height: 38px; display: grid; place-items: center; border: 1px solid var(--divider-color); border-radius: 12px; font-weight: 600; }
  .channel-card-title { flex: 1; min-width: 0; font-size: 15px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .channel-card-title.main { color: var(--primary-color); }
  .lock-own { color: var(--primary-color); }
  .lock-open { color: #b03cff; }

  .channel-card-body {
    padding: 14px;
    border-top: 1px solid var(--divider-color);
  }
`;

/* ── Device Actions ── */
export const deviceActionStyles = css`
  .device-actions-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 12px;
  }

  .device-action-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 20px 16px;
    background: var(--primary-background-color);
    border: 1px solid var(--divider-color);
    border-radius: 18px;
    cursor: pointer;
    transition: all 0.15s;
    text-align: center;
  }

  .device-action-card:hover {
    border-color: var(--primary-color);
    background: var(--secondary-background-color);
  }

  .device-action-card.danger:hover {
    border-color: #f44336;
  }

  .device-action-card ha-icon {
    --mdc-icon-size: 28px;
    color: var(--primary-color);
  }

  .device-action-card.danger ha-icon {
    color: #f44336;
  }

  .device-action-card .action-name {
    font-size: 14px;
    font-weight: 500;
  }

  .device-action-card .action-desc {
    font-size: 12px;
    color: var(--secondary-text-color);
  }
`;

/* ── Jeden wygląd kontrolek ustawień: listy wyboru, pola i przyciski jak w aplikacji.
   Dokładane na końcu stylów komponentu, żeby zastąpić domyślny wygląd przeglądarki. ── */
export const controlStyles = css`
  select:not([hidden]) {
    -webkit-appearance: none;
    appearance: none;
    box-sizing: border-box;
    min-height: 48px;
    max-width: 100%;
    padding: 10px 44px 10px 16px;
    border: 1px solid var(--divider-color);
    border-radius: 18px;
    background-color: transparent;
    background-image: linear-gradient(45deg, transparent 50%, var(--secondary-text-color) 50%), linear-gradient(135deg, var(--secondary-text-color) 50%, transparent 50%);
    background-position: right 22px center, right 16px center;
    background-size: 6px 6px;
    background-repeat: no-repeat;
    color: var(--primary-text-color);
    font: inherit;
    font-size: 15px;
    cursor: pointer;
  }

  select option { background: var(--card-background-color); color: var(--primary-text-color); }

  input:not([type="checkbox"]):not([type="radio"]):not([type="color"]):not([type="range"]):not([type="file"]):not([hidden]),
  textarea:not([hidden]) {
    box-sizing: border-box;
    min-height: 48px;
    max-width: 100%;
    padding: 10px 16px;
    border: 1px solid var(--divider-color);
    border-radius: 18px;
    background-color: transparent;
    color: var(--primary-text-color);
    font: inherit;
    font-size: 15px;
  }

  select:focus, input:focus, textarea:focus { outline: 2px solid var(--primary-color); outline-offset: -1px; }
  select:disabled, input:disabled, textarea:disabled { opacity: 0.45; cursor: default; }

  input[type="checkbox"]:not([role="switch"]), input[type="radio"] { width: 20px; height: 20px; accent-color: var(--primary-color); flex: none; }
  input[type="range"] { accent-color: var(--primary-color); }

  button:not(.row):not(.head):not(.card):not(.item):not(.reveal-btn):not(.icon-btn) { border-radius: 999px; min-height: 40px; font-family: inherit; }

  input[type="file"]::file-selector-button {
    min-height: 40px;
    margin-right: 10px;
    padding: 0 16px;
    border: 1px solid var(--divider-color);
    border-radius: 999px;
    background: transparent;
    color: var(--primary-text-color);
    font: inherit;
    cursor: pointer;
  }
`;

/* Działy ekranu ustawień jako osobne karty (jak w aplikacji). */
export const cardStyles = css`
  .settings-panel-body:has(> .settings-section) { background: none; padding: 0; }
  .settings-panel-body:has(> .settings-section) > * { background: var(--card-background-color); border-radius: 22px; padding: 16px; margin: 0 0 12px; border: none; box-sizing: border-box; }
  .settings-panel-body > mesh-toggle { display: flex; }
  .settings-section > * + * { margin-top: 12px; }
  .nav-search input[type="search"]:not([hidden]) { border: none; min-height: 0; padding: 0; outline: none; }
`;
