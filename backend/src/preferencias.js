// Preferências: texto livre que pode ter links. Os links ganham prévia (título e imagem).
const dns = require('dns');
const http = require('http');
const https = require('https');
const net = require('net');
const zlib = require('zlib');

const MAX_PREVIAS = 3;
const MAX_BYTES = 1024 * 1024;
const TEMPO = 6000;

// Divide o texto em pedaços: { texto } ou { texto, url }.
function dividir(texto) {
  const partes = [];
  let fim = 0;
  for (const achado of texto.matchAll(/(?:https?:\/\/|www\.)[^\s<>"]+/gi)) {
    let link = achado[0].replace(/[.,;:!?'\]}]+$/, '');
    if (link.endsWith(')') && !link.includes('(')) link = link.replace(/\)+$/, '');
    const endereco = /^www\./i.test(link) ? `https://${link}` : link;
    if (!URL.canParse(endereco)) continue;
    if (achado.index > fim) partes.push({ texto: texto.slice(fim, achado.index) });
    partes.push({ texto: link, url: new URL(endereco).href });
    fim = achado.index + link.length;
  }
  if (fim < texto.length) partes.push({ texto: texto.slice(fim) });
  return partes;
}

// ---------- Prévia ----------

// O servidor abre links escritos por outras pessoas, então só pode alcançar a
// internet, nunca este PC nem os aparelhos da rede.
const proibidos = new net.BlockList();
for (const [rede, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3],
]) proibidos.addSubnet(rede, bits, 'ipv4');
proibidos.addSubnet('2001::', 23, 'ipv6');
proibidos.addSubnet('2002::', 16, 'ipv6');
const ipv6Publico = new net.BlockList();
ipv6Publico.addSubnet('2000::', 3, 'ipv6');

function ipPublico(ip) {
  if (net.isIPv4(ip)) return !proibidos.check(ip, 'ipv4');
  return net.isIPv6(ip) && ipv6Publico.check(ip, 'ipv6') && !proibidos.check(ip, 'ipv6');
}

// Confere o IP na própria conexão, para o endereço não mudar entre a checagem e o uso.
function resolverPublico(host, opcoes, pronto) {
  dns.lookup(host, { ...opcoes, all: true }, (erro, enderecos) => {
    if (erro) return pronto(erro);
    const ok = enderecos.filter((e) => ipPublico(e.address));
    if (!ok.length) return pronto(new Error('endereço não permitido'));
    return opcoes.all ? pronto(null, ok) : pronto(null, ok[0].address, ok[0].family);
  });
}

function exigirPermitido(url) {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!/^https?:$/.test(url.protocol) || url.port || url.username || (net.isIP(host) && !ipPublico(host))) {
    throw new Error('endereço não permitido');
  }
}

function pedir(url, signal) {
  exigirPermitido(url);
  return new Promise((ok, falha) => {
    const pedido = (url.protocol === 'https:' ? https : http).get(url, {
      agent: false,
      lookup: resolverPublico,
      signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; LinkPreview/1.0)',
        Accept: 'text/html,image/*;q=0.8',
        'Accept-Language': 'pt-BR,pt;q=0.9',
        'Accept-Encoding': 'gzip, br',
      },
    }, ok);
    pedido.on('error', falha);
  });
}

async function lerCorpo(resposta) {
  const codificacao = resposta.headers['content-encoding'];
  const descompactar = { gzip: zlib.createGunzip, br: zlib.createBrotliDecompress }[codificacao];
  let fluxo = resposta;
  if (descompactar) {
    fluxo = resposta.pipe(descompactar());
    resposta.on('error', (erro) => fluxo.destroy(erro));
  }
  const pedacos = [];
  let total = 0;
  for await (const pedaco of fluxo) {
    pedacos.push(pedaco);
    total += pedaco.length;
    if (total >= MAX_BYTES) break;
  }
  return Buffer.concat(pedacos).subarray(0, MAX_BYTES);
}

function decodificar(corpo, tipo) {
  const charset = /charset=["']?([\w-]+)/i.exec(tipo)?.[1]
    || /<meta[^>]{0,200}charset=["']?([\w-]+)/i.exec(corpo.subarray(0, 4096).toString('latin1'))?.[1] || 'utf-8';
  try { return new TextDecoder(charset).decode(corpo); } catch { return corpo.toString('utf8'); }
}

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const semEntidades = (texto) =>
  texto.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (tudo, dec, hex, nome) => {
    if (nome) return ENTIDADES[nome.toLowerCase()] ?? tudo;
    const n = dec ? Number(dec) : parseInt(hex, 16);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });
const limpar = (texto, max) =>
  [...semEntidades(texto || '').replace(/[\s\p{Cc}]+/gu, ' ').trim()].slice(0, max).join('').toWellFormed();

const nomeDoSite = (url) => url.hostname.replace(/^www\./, '');

function lerPagina(html, url) {
  const metas = {};
  for (const [tag] of html.matchAll(/<meta\s[^>]{0,3000}>/gi)) {
    const a = {};
    for (const m of tag.matchAll(/([a-z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) a[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4];
    const chave = (a.property || a.name || '').toLowerCase();
    if (chave && a.content) metas[chave] ??= a.content;
  }
  const titulo = limpar(metas['og:title'] || metas['twitter:title'] || /<title[^>]{0,200}>([^<]{1,1000})/i.exec(html)?.[1], 140);
  const foto = semEntidades(metas['og:image:secure_url'] || metas['og:image'] || metas['twitter:image'] || '').trim();
  let imagem = null;
  if (foto && URL.canParse(foto, url)) {
    const endereco = new URL(foto, url);
    if (endereco.protocol === 'http:') endereco.protocol = 'https:';
    if (endereco.protocol === 'https:' && endereco.href.length <= 2000) imagem = endereco.href;
  }
  return titulo || imagem ? { titulo: titulo || nomeDoSite(url), imagem } : null;
}

// Devolve { titulo, imagem } ou null. Sem prévia, o link continua clicável no texto.
async function buscarPrevia(endereco) {
  const signal = AbortSignal.timeout(TEMPO);
  let resposta;
  try {
    let url = new URL(endereco);
    for (let saltos = 0; saltos < 5; saltos++) {
      resposta = await pedir(url, signal);
      const { statusCode, headers } = resposta;
      if (statusCode >= 300 && statusCode < 400 && headers.location) {
        resposta.destroy();
        url = new URL(headers.location, url);
        continue;
      }
      if (statusCode !== 200) return null;
      const tipo = headers['content-type'] || '';
      if (/^image\//i.test(tipo)) return url.protocol === 'https:' ? { titulo: nomeDoSite(url), imagem: url.href } : null;
      if (!/html/i.test(tipo)) return null;
      return lerPagina(decodificar(await lerCorpo(resposta), tipo), url);
    }
    return null;
  } catch {
    return null;
  } finally {
    resposta?.destroy();
  }
}

async function montarPrevias(texto, buscar = buscarPrevia) {
  const urls = [...new Set(dividir(texto || '').flatMap((p) => p.url ?? []))].slice(0, MAX_PREVIAS);
  const previas = await Promise.all(urls.map(async (url) => {
    const previa = await buscar(url);
    return previa && { url, site: nomeDoSite(new URL(url)), ...previa };
  }));
  return previas.filter(Boolean);
}

module.exports = { dividir, montarPrevias, buscarPrevia, lerPagina, ipPublico };
