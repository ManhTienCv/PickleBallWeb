import crypto from 'crypto'

export default async function handler(req, res) {
  const reqOrigin = req.headers.origin || 'https://pickleball-manhtien.vercel.app'
  res.setHeader('Access-Control-Allow-Credentials', 'true')
  res.setHeader('Access-Control-Allow-Origin', reqOrigin)
  res.setHeader('Vary', 'Origin')
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST')
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization'
  )

  if (req.method === 'OPTIONS') {
    res.status(200).end()
    return
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method Not Allowed' })
  }

  try {
    let body = req.body
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body)
      } catch {
        body = {}
      }
    } else if (!body || typeof body !== 'object') {
      body = {}
    }

    const { orderCode = `ORD-${Date.now()}`, amount = 50000, redirectUrl: clientRedirect } = body

    const partnerCode = process.env.MOMO_PARTNER_CODE || 'MOMOBKUN20180529'
    const accessKey = process.env.MOMO_ACCESS_KEY || 'klm05TvNBzhg7h7j'
    const secretKey = process.env.MOMO_SECRET_KEY || 'at67qH6mk8w5Y1nAyMoYKMWACiEi2bsa'
    const endpoint = process.env.MOMO_ENDPOINT || 'https://test-payment.momo.vn/v2/gateway/api/create'

    const timestamp = Date.now()
    const fullOrderId = `${orderCode}_${timestamp}`
    const requestId = `REQ_${timestamp}`
    const numAmount = Math.round(Math.max(1000, Number(amount) || 50000))
    const orderInfo = `Thanh toan don hang #${orderCode}`
    const extraData = ''
    const requestType = 'payWithMethod'

    let clientOrigin = ''
    if (req.headers.origin && typeof req.headers.origin === 'string') {
      clientOrigin = req.headers.origin
    } else if (req.headers.referer && typeof req.headers.referer === 'string') {
      try {
        clientOrigin = new URL(req.headers.referer).origin
      } catch {}
    }

    if (!clientOrigin) {
      const host = req.headers['x-forwarded-host'] || req.headers.host || 'pickleball-manhtien.vercel.app'
      const proto = req.headers['x-forwarded-proto'] || 'https'
      clientOrigin = `${proto}://${host}`
    }

    if (clientOrigin.includes('demopick-client.vercel.app')) {
      clientOrigin = clientOrigin.replace('demopick-client.vercel.app', 'pickleball-manhtien.vercel.app')
    }

    const defaultRedirect = `${clientOrigin}/payment/momo/callback`
    let redirectUrl =
      clientRedirect && typeof clientRedirect === 'string' && clientRedirect.trim() !== ''
        ? clientRedirect.trim()
        : defaultRedirect

    if (redirectUrl.startsWith('/')) {
      redirectUrl = `${clientOrigin}${redirectUrl}`
    }
    if (redirectUrl.includes('demopick-client.vercel.app')) {
      redirectUrl = redirectUrl.replace('demopick-client.vercel.app', 'pickleball-manhtien.vercel.app')
    }

    // Backend Webhook IPN URL (NEVER point ipnUrl to Frontend SPA callback!)
    const ipnUrl =
      process.env.MOMO_IPN_URL || 'https://pickleballweb.onrender.com/api/v1/webhooks/payment/momo'

    const rawSignature =
      `accessKey=${accessKey}` +
      `&amount=${numAmount}` +
      `&extraData=${extraData}` +
      `&ipnUrl=${ipnUrl}` +
      `&orderId=${fullOrderId}` +
      `&orderInfo=${orderInfo}` +
      `&partnerCode=${partnerCode}` +
      `&redirectUrl=${redirectUrl}` +
      `&requestId=${requestId}` +
      `&requestType=${requestType}`

    const signature = crypto.createHmac('sha256', secretKey).update(rawSignature).digest('hex')

    const payload = {
      partnerCode,
      partnerName: 'DemoPick Sports',
      storeId: 'DemoPickStore',
      requestId,
      amount: numAmount,
      orderId: fullOrderId,
      orderInfo,
      redirectUrl,
      ipnUrl,
      lang: 'vi',
      extraData,
      requestType,
      signature,
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })

    const rawText = await response.text()
    let data = null
    try {
      data = JSON.parse(rawText)
    } catch {
      return res.status(502).json({
        error: 'MOMO_GATEWAY_UNAVAILABLE',
        message: 'Cổng MoMo Sandbox đang tạm chặn kết nối từ máy chủ Cloud. Vui lòng chuyển sang Quét Mã VietQR.',
      })
    }

    if (!response.ok || !data?.payUrl) {
      return res.status(502).json({
        error: 'MOMO_GATEWAY_UNAVAILABLE',
        message:
          data?.message ||
          'Cổng MoMo Sandbox hiện không phản hồi URL thanh toán. Vui lòng chuyển sang Quét Mã VietQR.',
        details: data,
      })
    }

    return res.status(200).json(data)
  } catch (err) {
    console.error('MoMo Vercel serverless error:', err)
    return res.status(502).json({
      error: 'MOMO_GATEWAY_UNAVAILABLE',
      message: 'Không thể kết nối tới cổng MoMo Sandbox. Vui lòng chuyển sang Quét Mã VietQR.',
      details: err.message,
    })
  }
}
