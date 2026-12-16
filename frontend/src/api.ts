export type ApiVenue = {
  name: string
  location: string
  contact_phone: string
  contact_email: string
  booking_link: string
  description: string
}

export type ApiCourt = {
  id: number
  name: string
  detail: string
  weekday_rate: string
  weekend_rate: string
  operating_mode: 'all_day' | 'custom' | 'closed'
  opens_at_hour: number
  closes_at_hour: number
  rate: string
  slots: { hour: number; status: 'available' | 'pending' | 'booked' | 'closed' }[]
}

export type ApiInventoryItem = {
  key: string
  name: string
  unit: 'booking' | 'pack' | 'hour'
  rate: string
  stock: number
  is_available: boolean
}

export type ApiBookingSlot = { court_id: number; court_name: string; hour: number; rate: string }

export type ApiBooking = {
  reference: string
  date: string
  player_name: string
  mobile: string
  status: 'pending' | 'confirmed' | 'declined' | 'cancelled'
  source: string
  quoted_total: string
  slots: ApiBookingSlot[]
  equipment: {
    item: string
    item_name: string
    quantity: number
    unit_rate: string
    slot: ApiBookingSlot | null
  }[]
  created_at: string
}

export type ApiBlock = { id: number; court_id: number; date: string; hour: number; reason: string }

export type ApiBookingPayload = {
  date: string
  player_name: string
  mobile: string
  slots: { court_id: number; hour: number }[]
  equipment: { item: string; quantity: number; slots?: { court_id: number; hour: number }[] }[]
  quoted_total: string
}

export class ApiError extends Error {
  status: number
  body: Record<string, unknown>

  constructor(status: number, body: Record<string, unknown>) {
    super(typeof body.detail === 'string' ? body.detail : `Request failed (${status})`)
    this.status = status
    this.body = body
  }
}

function csrfToken() {
  return document.cookie.match(/(?:^|; )csrftoken=([^;]+)/)?.[1] ?? ''
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = init.method ?? 'GET'
  const headers = new Headers(init.headers)
  if (init.body) headers.set('Content-Type', 'application/json')
  if (method !== 'GET') headers.set('X-CSRFToken', csrfToken())

  let response: Response
  try {
    response = await fetch(`/api${path}`, { ...init, headers, credentials: 'same-origin' })
  } catch {
    throw new ApiError(0, { detail: 'Cannot reach the booking server. Check that it is running.' })
  }
  const body = response.status === 204 ? {} : await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(response.status, body)
  return body as T
}

const post = <T>(path: string, data?: unknown) =>
  request<T>(path, { method: 'POST', body: data === undefined ? undefined : JSON.stringify(data) })

export const api = {
  venue: () => request<ApiVenue>('/venue/'),
  courts: (date: string) => request<{ date: string; courts: ApiCourt[] }>(`/courts/?date=${date}`),
  equipment: () => request<ApiInventoryItem[]>('/equipment/'),
  createBooking: (payload: ApiBookingPayload) => post<ApiBooking>('/booking-requests/', payload),
  lookupBooking: (reference: string, mobile: string) =>
    post<ApiBooking>('/booking-requests/lookup/', { reference, mobile }),
  staffSession: () => request<{ username: string }>('/auth/session/'),
  staffLogin: async (username: string, password: string) => {
    await request('/auth/csrf/')
    return post<{ username: string }>('/auth/login/', { username, password })
  },
  staffLogout: () => post('/auth/logout/'),
  staffBookings: () => request<ApiBooking[]>('/staff/booking-requests/'),
  staffAction: (reference: string, action: 'confirm' | 'decline' | 'cancel') =>
    post<ApiBooking>(`/staff/booking-requests/${reference}/${action}/`),
  staffReschedule: (reference: string, payload: { date: string; slots: { court_id: number; hour: number }[] }) =>
    post<ApiBooking>(`/staff/booking-requests/${reference}/reschedule/`, payload),
  staffCreateBooking: (payload: {
    date: string
    player_name: string
    mobile: string
    source: string
    slots: { court_id: number; hour: number }[]
  }) => post<ApiBooking>('/staff/bookings/', payload),
  staffBlocks: () => request<ApiBlock[]>('/staff/blocks/'),
  staffCreateBlock: (payload: {
    court_id: number
    date: string
    start_hour: number
    end_hour: number
    reason: string
  }) => post<ApiBlock[]>('/staff/blocks/', payload),
  staffDeleteBlock: (id: number) => request<Record<string, never>>(`/staff/blocks/${id}/`, { method: 'DELETE' }),
}
