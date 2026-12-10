export function erroApiTemporario(erro) {
  const codigo = erro?.status ?? erro?.code ?? erro?.error?.code;
  if ([429, 502, 503, 504].includes(Number(codigo))) return true;

  const mensagem = erro instanceof Error ? erro.message : String(erro);
  return /"code"\s*:\s*(429|502|503|504)|UNAVAILABLE|RESOURCE_EXHAUSTED/i.test(mensagem);
}
