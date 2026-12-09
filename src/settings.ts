import { App, PluginSettingTab, Setting } from 'obsidian';
import type MermaidCanvasPlugin from './main';
import { CANVAS_THEMES, CanvasThemeId } from './themes';
import { AI_PROVIDER_DEFAULTS, AiProviderId } from './import/image-to-mermaid';

export type DoubleClickAction = 'fit' | 'fullscreen' | 'none';
export type PngBackgroundMode = 'theme' | 'white' | 'transparent';
export type PngExportScale = 1 | 2 | 3;

export interface PluginSettings {
  theme: CanvasThemeId;
  zoomSensitivity: number; // 1-10 scale, mapped internally
  doubleClickAction: DoubleClickAction;
  showDotGrid: boolean;
  pngBackground: PngBackgroundMode;
  pngScale: PngExportScale;
  // Optional BYOK Vision AI settings for external screenshot -> Mermaid conversion
  aiProvider: AiProviderId;
  aiEndpoint: string;
  aiModel: string;
  aiApiKey: string;
}

export const DEFAULT_SETTINGS: PluginSettings = {
  theme: 'obsidian',
  zoomSensitivity: 5,
  doubleClickAction: 'fit',
  showDotGrid: false,
  pngBackground: 'theme',
  pngScale: 2,
  aiProvider: 'openai-compatible',
  aiEndpoint: AI_PROVIDER_DEFAULTS['openai-compatible'].endpoint,
  aiModel: AI_PROVIDER_DEFAULTS['openai-compatible'].model,
  aiApiKey: '',
};

export class MermaidCanvasSettingTab extends PluginSettingTab {
  plugin: MermaidCanvasPlugin;

  constructor(app: App, plugin: MermaidCanvasPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName('Canvas theme')
      .setDesc('Visual theme applied to diagram canvases and exported images.')
      .addDropdown((dropdown) => {
        for (const theme of CANVAS_THEMES) {
          dropdown.addOption(theme.id, theme.label);
        }
        dropdown
          .setValue(this.plugin.settings.theme)
          .onChange(async (value) => {
            await this.plugin.setTheme(value as CanvasThemeId);
          });
      });

    new Setting(containerEl)
      .setName('Zoom sensitivity')
      .setDesc('Controls how fast zoom responds to the mouse wheel. Lower is smoother but slower.')
      .addSlider((slider) =>
        slider
          .setLimits(1, 10, 1)
          .setValue(this.plugin.settings.zoomSensitivity)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.zoomSensitivity = value;
            await this.plugin.saveSettings();
            this.plugin.applySettingsToOpenViews();
          }),
      );

    new Setting(containerEl)
      .setName('Double-click action')
      .setDesc('Action triggered when double-clicking a diagram canvas.')
      .addDropdown((dropdown) =>
        dropdown
          .addOption('fit', 'Fit to canvas')
          .addOption('fullscreen', 'Toggle fullscreen')
          .addOption('none', 'Do nothing')
          .setValue(this.plugin.settings.doubleClickAction)
          .onChange(async (value) => {
            this.plugin.settings.doubleClickAction = value as DoubleClickAction;
            await this.plugin.saveSettings();
            this.plugin.applySettingsToOpenViews();
          }),
      );

    new Setting(containerEl)
      .setName('Canvas dot grid')
      .setDesc('Show a subtle dot-grid background behind diagrams.')
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.showDotGrid)
          .onChange(async (value) => {
            this.plugin.settings.showDotGrid = value;
            await this.plugin.saveSettings();
            this.plugin.applySettingsToOpenViews();
          }),
      );

    new Setting(containerEl)
      .setName('PNG export background')
      .setDesc('Background color used when copying or exporting PNG images.')
      .addDropdown((dropdown) =>
        dropdown
          .addOption('theme', 'Match active theme')
          .addOption('white', 'White')
          .addOption('transparent', 'Transparent')
          .setValue(this.plugin.settings.pngBackground)
          .onChange(async (value) => {
            this.plugin.settings.pngBackground = value as PngBackgroundMode;
            await this.plugin.saveSettings();
            this.plugin.applySettingsToOpenViews();
          }),
      );

    new Setting(containerEl)
      .setName('PNG export scale')
      .setDesc('Resolution multiplier for copied and exported PNG images.')
      .addDropdown((dropdown) =>
        dropdown
          .addOption('1', '1x (Standard)')
          .addOption('2', '2x (Retina)')
          .addOption('3', '3x (Ultra HD)')
          .setValue(String(this.plugin.settings.pngScale))
          .onChange(async (value) => {
            const parsed = parseInt(value, 10);
            this.plugin.settings.pngScale = (parsed === 1 || parsed === 3 ? parsed : 2) as PngExportScale;
            await this.plugin.saveSettings();
            this.plugin.applySettingsToOpenViews();
          }),
      );

    // ── Image to Mermaid (Vision AI) ────────────────────────────
    new Setting(containerEl)
      .setName('Image import (AI)')
      .setDesc('Images exported by this plugin restore offline without AI. Configure a vision model below to convert external screenshots into editable Mermaid.')
      .setHeading();

    const currentPreset = AI_PROVIDER_DEFAULTS[this.plugin.settings.aiProvider] ?? AI_PROVIDER_DEFAULTS['openai-compatible'];

    new Setting(containerEl)
      .setName('AI provider')
      .setDesc('Choose a cloud vision API or local Ollama for private offline conversion.')
      .addDropdown((dropdown) => {
        for (const [id, info] of Object.entries(AI_PROVIDER_DEFAULTS)) {
          dropdown.addOption(id, info.label);
        }
        dropdown
          .setValue(this.plugin.settings.aiProvider)
          .onChange(async (value) => {
            const prevPreset = AI_PROVIDER_DEFAULTS[this.plugin.settings.aiProvider];
            const nextId = value as AiProviderId;
            const nextPreset = AI_PROVIDER_DEFAULTS[nextId];
            this.plugin.settings.aiProvider = nextId;
            // Auto-update endpoint & model if still matching previous default (or empty)
            if (!this.plugin.settings.aiEndpoint || this.plugin.settings.aiEndpoint === prevPreset?.endpoint) {
              this.plugin.settings.aiEndpoint = nextPreset.endpoint;
            }
            if (!this.plugin.settings.aiModel || this.plugin.settings.aiModel === prevPreset?.model) {
              this.plugin.settings.aiModel = nextPreset.model;
            }
            await this.plugin.saveSettings();
            this.display();
          });
      });

    new Setting(containerEl)
      .setName('API endpoint')
      .setDesc('Endpoint URL for vision requests (supports custom OpenAI-compatible proxies and local Ollama).')
      .addText((text) =>
        text
          .setPlaceholder(currentPreset.endpoint)
          .setValue(this.plugin.settings.aiEndpoint)
          .onChange(async (value) => {
            this.plugin.settings.aiEndpoint = value.trim();
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName('Model name')
      .setDesc('Vision-capable model identifier (e.g. gpt-4o-mini, qwen2.5vl:latest, gemini-2.5-flash).')
      .addText((text) =>
        text
          .setPlaceholder(currentPreset.model)
          .setValue(this.plugin.settings.aiModel)
          .onChange(async (value) => {
            this.plugin.settings.aiModel = value.trim();
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName('API key')
      .setDesc(
        currentPreset.requiresKey
          ? 'Stored locally in your vault settings. Images are only sent when you explicitly import a screenshot.'
          : 'Optional for local Ollama.',
      )
      .addText((text) => {
        text.inputEl.type = 'password';
        text
          .setPlaceholder(currentPreset.requiresKey ? 'sk-...' : 'Not required for Ollama')
          .setValue(this.plugin.settings.aiApiKey)
          .onChange(async (value) => {
            this.plugin.settings.aiApiKey = value.trim();
            await this.plugin.saveSettings();
          });
      });
  }
}
