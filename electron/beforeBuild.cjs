// Bo qua buoc quet node_modules bang PowerShell/npm list tren Windows
// vi toan bo giao dien da duoc Vite dong goi vao dist/ va electron/main.cjs chi dung module san co cua Node.js.
module.exports = async function beforeBuild() {
  return false;
};
