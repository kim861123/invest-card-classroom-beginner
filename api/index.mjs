// Vercel 서버리스 진입점입니다.
// 기존 Render/로컬 실행(`node server.mjs`)은 server.mjs가 그대로 처리하고,
// Vercel에서는 이 파일이 모든 요청을 넘겨받아 같은 로직을 실행합니다.
import { handleRequest } from "../server.mjs";

export default function handler(req, res) {
  return handleRequest(req, res);
}
