/** @type {import('tailwindcss').Config} */
const defaultTheme = require("tailwindcss/defaultTheme")
module.exports = {
  content: ["./src/**/*.{astro,html,js,jsx,md,mdx,svelte,ts,tsx,vue,mjs}"],
  darkMode: "class", // allows toggling dark mode manually
  theme: {
    extend: {
      fontFamily: {
        // Vazirmatn right after Roboto: Roboto has no Arabic letters, so Arabic and Persian words on an English
        // page (the language menu, names in comments, AI answers) are drawn in the site's own Arabic/Persian font
        // too, never in a system one. Right-to-left pages use Vazirmatn for everything (src/styles/rtl.css).
        sans: ["Roboto", "Vazirmatn", ...defaultTheme.fontFamily.sans],
      },
    },
  },
  plugins: [require("@tailwindcss/typography")],
}
