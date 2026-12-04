// Same options and callbacks as Razorpay Checkout, for both real and mock mode.
export interface Success { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }
export interface Failure { error: { description: string } }
export interface CheckoutOptions {
  key: string; order_id: string; amount: number; currency: string; name: string; description: string
  prefill: { email: string; name: string }
  handler: (response: Success) => void
  modal: { ondismiss: () => void }
}

declare global {
  interface Window {
    Razorpay?: new (o: CheckoutOptions) => { open: () => void; on: (e: 'payment.failed', cb: (f: Failure) => void) => void }
  }
}

export function loadRazorpay() {
  return new Promise<void>((resolve, reject) => {
    if (window.Razorpay) return resolve()
    const script = document.createElement('script')
    script.src = 'https://checkout.razorpay.com/v1/checkout.js'
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('Could not load Razorpay'))
    document.body.appendChild(script)
  })
}
