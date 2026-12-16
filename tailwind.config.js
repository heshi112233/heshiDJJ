/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Microsoft YaHei UI"', '"Microsoft YaHei"', '"PingFang SC"', '"SimHei"', 'sans-serif'],
        brush: ['"STXingkai"', '"FZShuTi"', '"KaiTi"', '"STKaiti"', 'serif'],
        serif: ['"SimSun"', '"Songti SC"', '"STSong"', 'serif'],
        condensed: ['"Arial Narrow"', '"Impact"', '"Segoe UI"', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
