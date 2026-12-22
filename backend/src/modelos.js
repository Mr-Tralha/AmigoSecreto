const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const e = (texto) => String(texto).replace(/[&<>"']/g, (c) => ESCAPES[c]);

const moldura = (conteudo) => `<!DOCTYPE html>
<html lang="pt-BR">
<body style="margin:0;padding:24px 12px;background:#FFD6DE;font-family:Arial,sans-serif;color:#3A0718">
  <table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px">
    <tr><td style="padding:28px 24px">${conteudo}
    </td></tr>
  </table>
</body>
</html>`;

const htmlCodigo = ({ codigo }) => moldura(`
      <h1 style="margin:0 0 12px;font-size:24px;color:#CC1230">Seu código</h1>
      <p style="margin:0 0 20px;font-size:16px;line-height:1.5">Digite este código no site para validar seu email:</p>
      <p style="margin:0 0 20px;padding:16px;background:#0C5B3C;border-radius:8px;color:#ffffff;font-size:34px;font-weight:bold;letter-spacing:6px;text-align:center">${e(codigo)}</p>
      <p style="margin:0;font-size:14px;line-height:1.5;color:#7A3F50">Ele vale por 10 minutos. Se você não pediu, ignore este email.</p>`);

const cartao = ({ url, titulo, imagem, site }) => `
      <a href="${e(url)}" style="display:block;margin:0 0 12px;border:1px solid #E9A9B7;border-radius:8px;color:#3A0718;text-decoration:none">${imagem ? `
        <img src="${e(imagem)}" alt="" width="430" style="display:block;width:100%;max-height:220px;object-fit:contain;border-radius:8px 8px 0 0">` : ''}
        <span style="display:block;padding:12px 14px"><strong style="font-size:15px">${e(titulo)}</strong><br><span style="font-size:13px;color:#7A3F50">${e(site)}</span></span>
      </a>`;

const htmlPreferencias = (tirou, { partes, previas }) => `
      <h2 style="margin:0 0 8px;font-size:18px">Preferências de ${e(tirou)}</h2>
      <p style="margin:0 0 16px;font-size:16px;line-height:1.5;word-break:break-word">${partes.map((p) =>
        p.url ? `<a href="${e(p.url)}" style="color:#CC1230">${e(p.texto)}</a>` : e(p.texto).replace(/\n/g, '<br>')).join('')}</p>${previas.map(cartao).join('')}`;

const htmlResultado = ({ nome, tirou, preferencias, sorteioNome, sorteioId, link }) => moldura(`
      <h1 style="margin:0 0 12px;font-size:24px;color:#CC1230">Olá, ${e(nome)}!</h1>
      <p style="margin:0 0 20px;font-size:16px;line-height:1.5">No sorteio <strong>${e(sorteioNome)}</strong>, você tirou:</p>
      <p style="margin:0 0 20px;padding:20px 16px;background:#0C5B3C;border-radius:8px;color:#ffffff;font-size:28px;font-weight:bold;text-align:center">${e(tirou)}</p>${preferencias ? htmlPreferencias(tirou, preferencias) : ''}
      <p style="margin:0 0 20px;font-size:16px;line-height:1.5">Agora vai atrás do presente do seu amigo secreto! 🎁 E não conte para ninguém.</p>
      <p style="margin:0;font-size:14px;color:#7A3F50">Sorteio ${link ? `<a href="${e(link)}" style="color:#7A3F50">${e(sorteioId)}</a>` : e(sorteioId)}</p>`);

module.exports = { htmlCodigo, htmlResultado };
