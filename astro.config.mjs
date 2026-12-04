import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import svelte from "@astrojs/svelte";
import tailwind from "@astrojs/tailwind";
import AstroPWA from "@vite-pwa/astro";
import { pluginCollapsibleSections } from "@expressive-code/plugin-collapsible-sections";
import { pluginLineNumbers } from "@expressive-code/plugin-line-numbers";
import swup from "@swup/astro";
import expressiveCode from "astro-expressive-code";
import icon from "astro-icon";
import { defineConfig } from "astro/config";
import rehypeAutolinkHeadings from "rehype-autolink-headings";
import rehypeComponents from "rehype-components"; /* Render the custom directive content */
import rehypeKatex from "rehype-katex";
import rehypeSlug from "rehype-slug";
import remarkDirective from "remark-directive"; /* Handle directives */
import remarkGithubAdmonitionsToDirectives from "remark-github-admonitions-to-directives";
import remarkMath from "remark-math";
import remarkSectionize from "remark-sectionize";
import { expressiveCodeConfig } from "./src/config.ts";
import { pluginLanguageBadge } from "./src/plugins/expressive-code/language-badge.ts";
import { AdmonitionComponent } from "./src/plugins/rehype-component-admonition.mjs";
import { GithubCardComponent } from "./src/plugins/rehype-component-github-card.mjs";
import { parseDirectiveNode } from "./src/plugins/remark-directive-rehype.js";
import { remarkExcerpt } from "./src/plugins/remark-excerpt.js";
import { remarkReadingTime } from "./src/plugins/remark-reading-time.mjs";
import { pluginCustomCopyButton } from "./src/plugins/expressive-code/custom-copy-button.js";

// The content admin (Sveltia CMS) is a plain file, public/admin/index.html. GitHub Pages serves it at /admin/,
// but the dev server serves files in public/ only by their full name, so /admin/ was a 404 there. On the dev
// server, do what Pages does: /admin → /admin/, and /admin/ → admin/index.html. The built site is unchanged.
const adminIndexOnDevServer = {
	name: "tadawi-admin-index-on-dev-server",
	/** @param {import('vite').ViteDevServer} server */
	configureServer(server) {
		server.middlewares.use((req, res, next) => {
			const [path, query] = (req.url ?? "").split("?");
			const search = query ? `?${query}` : "";
			if (path === "/admin") {
				res.writeHead(302, { Location: `/admin/${search}` });
				res.end();
				return;
			}
			if (path === "/admin/") req.url = `/admin/index.html${search}`;
			next();
		});
	},
};

// https://astro.build/config
export default defineConfig({
	site: "https://tadawilifetech.com",
	base: "/",
	trailingSlash: "always",
	integrations: [
		tailwind({
			nesting: true,
		}),
		swup({
			theme: false,
			animationClass: "transition-swup-", // see https://swup.js.org/options/#animationselector
			// the default value `transition-` cause transition delay
			// when the Tailwind class `transition-all` is used
			containers: ["main", "#toc"],
			smoothScrolling: true,
			cache: true,
			preload: true,
			accessibility: true,
			updateHead: true,
			updateBodyClass: false,
			globalInstance: true,
		}),
		icon({
			include: {
				"preprocess: vitePreprocess(),": ["*"],
				"fa6-brands": ["*"],
				"fa6-regular": ["*"],
				"fa6-solid": ["*"],
			},
		}),
		expressiveCode({
			themes: [expressiveCodeConfig.theme, expressiveCodeConfig.theme],
			plugins: [
				pluginCollapsibleSections(),
				pluginLineNumbers(),
				pluginLanguageBadge(),
				pluginCustomCopyButton()
			],
			defaultProps: {
				wrap: true,
				overridesByLang: {
					'shellsession': {
						showLineNumbers: false,
					},
				},
			},
			styleOverrides: {
				codeBackground: "var(--codeblock-bg)",
				borderRadius: "0.75rem",
				borderColor: "none",
				codeFontSize: "0.875rem",
				codeFontFamily: "'JetBrains Mono Variable', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
				codeLineHeight: "1.5rem",
				frames: {
					editorBackground: "var(--codeblock-bg)",
					terminalBackground: "var(--codeblock-bg)",
					terminalTitlebarBackground: "var(--codeblock-topbar-bg)",
					editorTabBarBackground: "var(--codeblock-topbar-bg)",
					editorActiveTabBackground: "none",
					editorActiveTabIndicatorBottomColor: "var(--primary)",
					editorActiveTabIndicatorTopColor: "none",
					editorTabBarBorderBottomColor: "var(--codeblock-topbar-bg)",
					terminalTitlebarBorderBottomColor: "none"
				},
				textMarkers: {
					delHue: 0,
					insHue: 180,
					markHue: 250
				}
			},
			frames: {
				showCopyToClipboardButton: false,
			}
		}),
		react(),
		svelte(),
		AstroPWA({
			registerType: "autoUpdate",
			injectRegister: "script-defer",
			devOptions: {
				enabled: true,
			},
			experimental: {
				directoryAndTrailingSlashHandler: true,
			},
			workbox: {
				navigateFallback: "/404/",
				// The admin pages always come from the network, so a new version of them is used at once
				navigateFallbackDenylist: [/^\/(?:[a-z]{2}\/)?admin(?:-comments)?(?:\/|$)/],
				globPatterns: ["**/*.{js,css,html,ico,png,svg,webp,avif,json,txt,xml}"],
				globIgnores: ["admin/**", "*/admin/**", "admin-comments/**"],
			},
			manifest: {
				id: "/",
				name: "Tadawi Life Tech",
				short_name: "Tadawi",
				description: "Tadawi Life Tech progressive web app for health tech products, content, and catalog browsing.",
				start_url: "/",
				scope: "/",
				display: "standalone",
				orientation: "portrait-primary",
				theme_color: "#4058b2",
				background_color: "#4058b2",
				categories: ["medical", "health", "shopping"],
				icons: [
					{
						src: "/pwa/android-chrome-192x192.png",
						sizes: "192x192",
						type: "image/png",
					},
					{
						src: "/pwa/android-chrome-512x512.png",
						sizes: "512x512",
						type: "image/png",
					},
					{
						src: "/pwa/maskable-192x192.png",
						sizes: "192x192",
						type: "image/png",
						purpose: "maskable",
					},
					{
						src: "/pwa/maskable-512x512.png",
						sizes: "512x512",
						type: "image/png",
						purpose: "maskable",
					},
				],
			},
		}),
		sitemap({
			// Filter out admin, auth, and API pages
			filter: (page) =>
				!page.includes("/admin") &&
				!page.includes("/admin-comments") &&
				!page.includes("/404"),
			// Serialise per-page priority and changefreq
			serialize(item) {
				// Product pages: high priority, weekly update
				if (item.url.includes("/products/")) {
					return { ...item, changefreq: "weekly", priority: 0.9, lastmod: new Date().toISOString() };
				}
				// Blog posts: medium priority, monthly
				if (item.url.includes("/posts/")) {
					return { ...item, changefreq: "monthly", priority: 0.7 };
				}
				// Home / listing pages: high priority, daily
				if (item.url.match(/\/(en\/|ar\/|fa\/)?$/)) {
					return { ...item, changefreq: "daily", priority: 1.0 };
				}
				return { ...item, changefreq: "monthly", priority: 0.5 };
			},
			// i18n: map locale prefixes → BCP-47 language tags for hreflang
			i18n: {
				defaultLocale: "en",
				locales: {
					en: "en",
					ar: "ar",
					fa: "fa",
				},
			},
		}),
	],
	markdown: {
		remarkPlugins: [
			remarkMath,
			remarkReadingTime,
			remarkExcerpt,
			remarkGithubAdmonitionsToDirectives,
			remarkDirective,
			remarkSectionize,
			parseDirectiveNode,
		],
		rehypePlugins: [
			rehypeKatex,
			rehypeSlug,
			[
				rehypeComponents,
				{
					components: {
						github: GithubCardComponent,
						note: (x, y) => AdmonitionComponent(x, y, "note"),
						tip: (x, y) => AdmonitionComponent(x, y, "tip"),
						important: (x, y) => AdmonitionComponent(x, y, "important"),
						caution: (x, y) => AdmonitionComponent(x, y, "caution"),
						warning: (x, y) => AdmonitionComponent(x, y, "warning"),
					},
				},
			],
			[
				rehypeAutolinkHeadings,
				{
					behavior: "append",
					properties: {
						className: ["anchor"],
					},
					content: {
						type: "element",
						tagName: "span",
						properties: {
							className: ["anchor-icon"],
							"data-pagefind-ignore": true,
						},
						children: [
							{
								type: "text",
								value: "#",
							},
						],
					},
				},
			],
		],
	},
	vite: {
		plugins: [adminIndexOnDevServer],
		build: {
			rollupOptions: {
				onwarn(warning, warn) {
					// temporarily suppress this warning
					if (
						warning.message.includes("is dynamically imported by") &&
						warning.message.includes("but also statically imported by")
					) {
						return;
					}
					warn(warning);
				},
			},
		},
	},
});
