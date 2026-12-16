import { useCallback, useEffect, useState, type FormEvent, type KeyboardEvent } from 'react'
import './App.css'
import {
  ApiError,
  api,
  type ApiBooking,
  type ApiBookingPayload,
  type ApiCourt,
  type ApiInventoryItem,
  type ApiSession,
  type ApiSessionLookup,
  type ApiVenue,
} from './api'

type Court = {
  id: number
  name: string
  weekdayRate: number
  weekendRate: number
  detail: string
  availabilityMode: 'open' | 'custom' | 'closed'
  openHour: number
  closeHour: number
}

type BookingSlot = {
  courtId: number
  hour: number
  rate: number
}

type EquipmentKey = 'paddles' | 'ballPacks'
type HourlyEquipmentKey = 'trainingKits' | 'ballMachines'
type EquipmentSelection = Record<EquipmentKey, number> & { beginnerBundle: boolean }
type HourlyEquipmentSelection = Record<HourlyEquipmentKey, BookingSlot[]>
type SavedEquipmentExtras = {
  ballPacks?: number
  beginnerBundle?: boolean
  trainingKits?: number
  ballMachines?: number
  trainingKitSlots?: BookingSlot[]
  ballMachineSlots?: BookingSlot[]
}

type EquipmentHandoffStatus = 'Issued' | 'Returned'
type SavedEquipmentHandoff = {
  paddles?: EquipmentHandoffStatus
  ballPacks?: EquipmentHandoffStatus
  trainingKits?: EquipmentHandoffStatus
  ballMachines?: EquipmentHandoffStatus
}

type DemoRequest = {
  reference: string
  date: string
  playerName: string
  mobile: string
  slots: BookingSlot[]
  paddles: number
  extras?: SavedEquipmentExtras
  equipmentHandoff?: SavedEquipmentHandoff
  total: number
  status: 'Pending' | 'Confirmed' | 'Declined' | 'Cancelled'
  source?: 'Walk-in' | 'Phone' | 'Facebook' | 'Other'
  payments?: { method: string; amount: number }[]
  checkedIn?: boolean
}

type EquipmentOption = {
  id: EquipmentKey
  label: string
  rate: number
  unit: 'booking' | 'pack'
  stock: number
}

type HourlyEquipmentOption = {
  id: HourlyEquipmentKey
  label: string
  rate: number
  stock: number
}

type InventorySettings = Record<EquipmentKey | HourlyEquipmentKey, {
  rate: number
  stock: number
  available: boolean
}>

type InventoryId = keyof InventorySettings
type InventoryField = 'rate' | 'stock'
type InventoryDrafts = Record<InventoryId, Record<InventoryField, string>>

type VenueProfile = {
  name: string
  initials: string
  location: string
  bookingLink: string
  description: string
  showOpenPlay: boolean
  showCoaching: boolean
}

type SessionCard = {
  id: string
  date: string
  category: ApiSession['category']
  waitlistCount: number
  level: SkillLevel
  title: string
  time: string
  court: string
  price: number
  spotsRemaining: number
  description?: string
  coach?: string
  action: 'Request a spot' | 'Join waitlist' | 'Request lesson'
}

type Page = 'booking' | 'open-play' | 'coaching' | 'staff'
type Perspective = 'player' | 'staff'
type StaffTab = 'Calendar' | 'Sessions' | 'Court settings' | 'Reports'
type StaffCalendarMode = 'Agenda' | 'Grid'
type SlotStatus = 'available' | 'booked' | 'pending'
type SkillLevel = 'All levels' | 'Beginner' | 'Intermediate' | 'Advanced'

type StaffCalendarEvent = {
  id: string
  hour: number
  courtId: number
  title: string
  detail: string
  gridDetail?: string
  kind: 'booking' | 'session' | 'block'
  status?: 'Pending' | 'Confirmed' | 'Blocked'
}

type StaffTimeBlock = {
  id: string
  date: string
  courtId: number
  hour: number
  reason: string
}

type StaffSessionCategory = 'Open play' | 'Clinic' | 'Private'
type StaffSessionParticipant = {
  id: string
  name: string
  reference: string
  status: 'Pending' | 'Confirmed' | 'Checked in' | 'Waitlisted' | 'Declined' | 'Cancelled'
  waitlistPosition?: number
}

type StaffSession = {
  id: string
  date?: string
  category: StaffSessionCategory
  title: string
  courtId: number
  skillLevel: SkillLevel
  capacity: number
  price: number
  startHour: number
  endHour: number
  participants: StaffSessionParticipant[]
}

type StaffSessionDraft = {
  capacity: number
  startHour: number
  endHour: number
}

type StaffRequestSelection = { kind: 'demo' } | { kind: 'saved'; reference: string }
type DemoPendingEquipment = {
  paddles: number
  ballPacks: number
  trainingKitSlots: BookingSlot[]
  ballMachineSlots: BookingSlot[]
}
type StaffRequestDraftOverrides = Record<
  string,
  Pick<DemoRequest, 'paddles' | 'extras' | 'equipmentHandoff' | 'total'>
>

type StaffReportRecord = {
  payments?: DemoRequest['payments']
  reference: string
  playerName: string
  status: DemoRequest['status']
  slots: BookingSlot[]
  total: number
}

const courts: Court[] = [
  { id: 1, name: 'Court 1', weekdayRate: 400, weekendRate: 400, detail: 'Classic court · Near entrance', availabilityMode: 'open', openHour: 8, closeHour: 22 },
  { id: 2, name: 'Court 2', weekdayRate: 400, weekendRate: 500, detail: 'Covered court · Center', availabilityMode: 'open', openHour: 8, closeHour: 22 },
  { id: 3, name: 'Court 3', weekdayRate: 450, weekendRate: 550, detail: 'Outdoor court · Garden side', availabilityMode: 'open', openHour: 8, closeHour: 22 },
  { id: 4, name: 'Court 4', weekdayRate: 400, weekendRate: 450, detail: 'Covered court · Clubhouse side', availabilityMode: 'open', openHour: 8, closeHour: 22 },
]

const defaultVenueProfile: VenueProfile = {
  name: 'Mactan Pickleball Club',
  initials: 'MPC',
  location: 'Lapu-Lapu City, Cebu',
  bookingLink: 'm.me/mactanpickleballclub',
  description: 'Submit your request and the venue will confirm your schedule.',
  showOpenPlay: true,
  showCoaching: true,
}

const hours = {
  overnight: [0, 1, 2, 3, 4, 5],
  morning: [6, 7, 8, 9, 10, 11],
  afternoon: [12, 13, 14, 15, 16, 17],
  evening: [18, 19, 20, 21, 22, 23],
}

const staffDemoEvents: StaffCalendarEvent[] = []
const unavailable: Record<number, Record<number, SlotStatus>> = {}
const staffRequestDrawerSessionKey = 'mactan-demo-staff-request-drawer'
const paddleRate = 80
const paddleStock = 8
const ballPackRate = 150
const trainingKitRate = 150
const ballMachineRate = 300
const beginnerBundleRate = 470
const bundlePaddles = 4
const bundleBallPacks = 1

const defaultInventorySettings: InventorySettings = {
  paddles: { rate: paddleRate, stock: paddleStock, available: true },
  ballPacks: { rate: ballPackRate, stock: 12, available: true },
  trainingKits: { rate: trainingKitRate, stock: 1, available: true },
  ballMachines: { rate: ballMachineRate, stock: 1, available: true },
}

function sessionCardFromApi(session: ApiSession): SessionCard {
  const level = (['Beginner', 'Intermediate', 'Advanced'] as const).find((item) => item === session.skill_level)
  return {
    id: String(session.id),
    date: session.date,
    category: session.category,
    level: level ?? 'All levels',
    title: session.title,
    time: `${formatClockTime(session.start_hour)}–${formatClockTime(session.end_hour)}`,
    court: session.court_name,
    price: Number(session.price),
    spotsRemaining: session.spots_remaining,
    waitlistCount: session.waitlist_count,
    description: session.description || undefined,
    coach: session.coach || undefined,
    action: session.category === 'private' ? 'Request lesson' : 'Request a spot',
  }
}

function emptyEquipmentSelection(): EquipmentSelection {
  return { paddles: 0, ballPacks: 0, beginnerBundle: false }
}

function emptyHourlyEquipmentSelection(): HourlyEquipmentSelection {
  return { trainingKits: [], ballMachines: [] }
}

function localDateString(date: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

function isWeekendDate(date: string) {
  const day = new Date(`${date}T12:00:00+08:00`).getUTCDay()
  return day === 0 || day === 6
}

const today = localDateString(new Date())

function formatDate(date: string) {
  return new Date(`${date}T12:00:00+08:00`).toLocaleDateString('en-PH', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'Asia/Manila',
  })
}

function formatRateDate(date: string) {
  return new Date(`${date}T12:00:00+08:00`).toLocaleDateString('en-PH', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'Asia/Manila',
  })
}

function formatClockTime(hour: number) {
  const normalizedHour = hour % 24
  return `${normalizedHour % 12 || 12}:00 ${normalizedHour < 12 ? 'AM' : 'PM'}`
}

function formatHour(hour: number) {
  return `${formatClockTime(hour)} – ${formatClockTime(hour + 1)}`
}

function formatHourRange(group: keyof typeof hours) {
  const groupHours = hours[group]
  return `${formatClockTime(groupHours[0])}–${formatClockTime(groupHours[groupHours.length - 1] + 1)}`
}

function formatEquipmentSlotLabel(slot: BookingSlot) {
  return `C${slot.courtId} ${slot.hour % 12 || 12}${slot.hour < 12 ? 'AM' : 'PM'}`
}

function sameBookingSlot(
  left: Pick<BookingSlot, 'courtId' | 'hour'>,
  right: Pick<BookingSlot, 'courtId' | 'hour'>,
) {
  return left.courtId === right.courtId && left.hour === right.hour
}

function formatMoney(amount: number) {
  return `₱${amount.toLocaleString('en-PH')}`
}

const statusLabels: Record<ApiBooking['status'], DemoRequest['status']> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  declined: 'Declined',
  cancelled: 'Cancelled',
}

const sourceLabels: Record<string, DemoRequest['source']> = {
  walk_in: 'Walk-in',
  phone: 'Phone',
  facebook: 'Facebook',
  other: 'Other',
}

const sourceValues: Record<NonNullable<DemoRequest['source']>, string> = {
  'Walk-in': 'walk_in',
  Phone: 'phone',
  Facebook: 'facebook',
  Other: 'other',
}

const equipmentIdByServerKey: Record<string, InventoryId> = {
  paddles: 'paddles',
  ball_packs: 'ballPacks',
  training_kit: 'trainingKits',
  ball_machine: 'ballMachines',
}

const serverKeyByEquipmentId: Record<InventoryId, string> = {
  paddles: 'paddles',
  ballPacks: 'ball_packs',
  trainingKits: 'training_kit',
  ballMachines: 'ball_machine',
}

function handoffFromApi(booking: ApiBooking): SavedEquipmentHandoff {
  const handoff: SavedEquipmentHandoff = {}
  for (const row of booking.equipment) {
    const id = equipmentIdByServerKey[row.item]
    if (id && row.handoff) handoff[id] = row.handoff === 'returned' ? 'Returned' : 'Issued'
  }
  return handoff
}

function bookingFromApi(booking: ApiBooking): DemoRequest {
  const toSlot = (slot: { court_id: number; hour: number; rate: string }): BookingSlot => ({
    courtId: slot.court_id,
    hour: slot.hour,
    rate: Number(slot.rate),
  })
  const quantityOf = (key: string) =>
    booking.equipment
      .filter((item) => item.item === key)
      .reduce((sum, item) => sum + item.quantity, 0)
  const slotsOf = (key: string) =>
    booking.equipment.flatMap((item) => (item.item === key && item.slot ? [toSlot(item.slot)] : []))

  return {
    reference: booking.reference,
    date: booking.date,
    playerName: booking.player_name,
    mobile: booking.mobile,
    slots: booking.slots.map(toSlot),
    paddles: quantityOf('paddles'),
    extras: {
      ballPacks: quantityOf('ball_packs'),
      beginnerBundle: quantityOf('beginner_bundle') > 0,
      trainingKitSlots: slotsOf('training_kit'),
      ballMachineSlots: slotsOf('ball_machine'),
    },
    total: Number(booking.quoted_total),
    status: statusLabels[booking.status],
    source: sourceLabels[booking.source],
    checkedIn: Boolean(booking.checked_in_at),
    equipmentHandoff: handoffFromApi(booking),
    payments: (booking.payments ?? []).map((payment) => ({
      method: paymentMethodLabels[payment.method] ?? payment.method,
      amount: Number(payment.amount),
    })),
  }
}

const paymentMethodKeys: Record<string, string> = {
  Cash: 'cash',
  GCash: 'gcash',
  'Bank transfer': 'bank_transfer',
  Other: 'other',
}

const paymentMethodLabels: Record<string, string> = {
  cash: 'Cash',
  gcash: 'GCash',
  bank_transfer: 'Bank transfer',
  other: 'Other',
}

function courtsFromApi(apiCourts: ApiCourt[]): Court[] {
  return apiCourts.map((court) => ({
    id: court.id,
    name: court.name,
    detail: court.detail,
    weekdayRate: Number(court.weekday_rate),
    weekendRate: Number(court.weekend_rate),
    availabilityMode:
      court.operating_mode === 'all_day' ? 'open' : court.operating_mode,
    openHour: court.operating_mode === 'all_day' ? 0 : court.opens_at_hour,
    closeHour: court.operating_mode === 'all_day' ? 24 : court.closes_at_hour,
  }))
}

function venueFromApi(venue: ApiVenue, current: VenueProfile): VenueProfile {
  return {
    ...current,
    name: venue.name,
    initials: venue.initials || current.initials,
    location: venue.location,
    bookingLink: venue.booking_link || current.bookingLink,
    description: venue.description || current.description,
    showOpenPlay: venue.show_open_play,
    showCoaching: venue.show_coaching,
  }
}

function inventoryFromApi(items: ApiInventoryItem[], current: InventorySettings): InventorySettings {
  const keys: Record<InventoryId, string> = {
    paddles: 'paddles',
    ballPacks: 'ball_packs',
    trainingKits: 'training_kit',
    ballMachines: 'ball_machine',
  }
  const next = { ...current }
  for (const id of Object.keys(keys) as InventoryId[]) {
    const item = items.find((candidate) => candidate.key === keys[id])
    next[id] = item
      ? { rate: Number(item.rate), stock: item.stock, available: item.is_available }
      : { ...current[id], available: false }
  }
  return next
}

async function fetchStaffData() {
  const [bookings, blocks] = await Promise.all([api.staffBookings(), api.staffBlocks()])
  return {
    requests: bookings.map(bookingFromApi),
    blocks: blocks.map(
      (block): StaffTimeBlock => ({
        id: String(block.id),
        date: block.date,
        courtId: block.court_id,
        hour: block.hour,
        reason: block.reason,
      }),
    ),
  }
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

function getStoredStaffRequestDrawer(): StaffRequestSelection | null {
  const saved = sessionStorage.getItem(staffRequestDrawerSessionKey)
  if (saved === 'demo') return { kind: 'demo' }
  if (saved?.startsWith('saved:')) {
    const reference = saved.slice('saved:'.length)
    if (reference) return { kind: 'saved', reference }
  }
  return null
}

function staffSessionFromApi(session: ApiSession): StaffSession {
  const categories = { open_play: 'Open play', clinic: 'Clinic', private: 'Private' } as const
  const levels: SkillLevel[] = ['Beginner', 'Intermediate', 'Advanced']
  const statuses = {
    requested: 'Pending',
    confirmed: 'Confirmed',
    checked_in: 'Checked in',
    waitlisted: 'Waitlisted',
    released: 'Cancelled',
    declined: 'Declined',
    cancelled: 'Cancelled',
  } as const
  return {
    id: String(session.id),
    date: session.date,
    category: categories[session.category],
    title: session.title,
    courtId: session.court_id,
    skillLevel: levels.find((level) => level === session.skill_level) ?? 'All levels',
    capacity: session.capacity,
    price: Number(session.price),
    startHour: session.start_hour,
    endHour: session.end_hour,
    participants: (session.registrations ?? []).map((registration) => ({
      id: String(registration.id),
      name: registration.player_name,
      reference: registration.reference,
      status: statuses[registration.status],
      waitlistPosition: registration.waitlist_position ?? undefined,
    })),
  }
}

function getVenueProfile(): VenueProfile {
  return defaultVenueProfile
}

function getCourtSettings(): Court[] {
  return courts
}

function getInventorySettings(): InventorySettings {
  return defaultInventorySettings
}

function createInventoryDrafts(settings: InventorySettings): InventoryDrafts {
  return {
    paddles: { rate: String(settings.paddles.rate), stock: String(settings.paddles.stock) },
    ballPacks: { rate: String(settings.ballPacks.rate), stock: String(settings.ballPacks.stock) },
    trainingKits: { rate: String(settings.trainingKits.rate), stock: String(settings.trainingKits.stock) },
    ballMachines: { rate: String(settings.ballMachines.rate), stock: String(settings.ballMachines.stock) },
  }
}

function trimSlotsToStock(slots: BookingSlot[], stock: number) {
  const usageByHour = new Map<number, number>()
  return slots.filter(({ hour }) => {
    const usage = usageByHour.get(hour) ?? 0
    if (usage >= stock) return false
    usageByHour.set(hour, usage + 1)
    return true
  })
}

function isSlotAllowedByCourtSettings(slot: BookingSlot, courtSettings: Court[]) {
  const court = courtSettings.find((item) => item.id === slot.courtId)
  return Boolean(
    court &&
      court.availabilityMode !== 'closed' &&
      (court.availabilityMode !== 'custom' || (slot.hour >= court.openHour && slot.hour < court.closeHour)),
  )
}

function App() {
  const [staffRequestDrawer, setStaffRequestDrawer] = useState<StaffRequestSelection | null>(
    () => getStoredStaffRequestDrawer(),
  )
  const [paymentMethod, setPaymentMethod] = useState('Cash')
  const [paymentAmount, setPaymentAmount] = useState('')
  const [paymentNote, setPaymentNote] = useState('')
  const [drawerNotice, setDrawerNotice] = useState('')
  const [rescheduleOpen, setRescheduleOpen] = useState(false)
  const [rescheduleDate, setRescheduleDate] = useState('')
  const [rescheduleCourtId, setRescheduleCourtId] = useState(1)
  const [rescheduleSlots, setRescheduleSlots] = useState<{ courtId: number; hour: number }[]>([])
  const [rescheduleCourts, setRescheduleCourts] = useState<ApiCourt[]>([])
  const [rescheduleError, setRescheduleError] = useState('')
  const [rescheduleBusy, setRescheduleBusy] = useState(false)
  const [page, setPage] = useState<Page>(() => (staffRequestDrawer ? 'staff' : 'booking'))
  const [perspective, setPerspective] = useState<Perspective>(() =>
    staffRequestDrawer ? 'staff' : 'player',
  )
  const [venueProfile, setVenueProfile] = useState<VenueProfile>(() => getVenueProfile())
  const [venueProfileDraft, setVenueProfileDraft] = useState<VenueProfile>(() => getVenueProfile())
  const [venueProfileError, setVenueProfileError] = useState('')
  const [courtSettings, setCourtSettings] = useState<Court[]>(() => getCourtSettings())
  const [courtSettingsErrors, setCourtSettingsErrors] = useState<Record<number, string>>({})
  const [inventorySettings, setInventorySettings] = useState<InventorySettings>(() => getInventorySettings())
  const [inventoryDrafts, setInventoryDrafts] = useState<InventoryDrafts>(
    () => createInventoryDrafts(getInventorySettings()),
  )
  const [inventoryErrors, setInventoryErrors] = useState<Partial<Record<InventoryId, string>>>({})
  const [date, setDate] = useState(() => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    return localDateString(tomorrow)
  })
  const [staffDate, setStaffDate] = useState(date)
  const [staffTab, setStaffTab] = useState<StaffTab>('Calendar')
  const [staffCalendarMode, setStaffCalendarMode] = useState<StaffCalendarMode>('Agenda')
  const [staffJumpHour, setStaffJumpHour] = useState('14')
  const [staffDialog, setStaffDialog] = useState<'booking' | 'block' | 'requests' | null>(null)
  const [showStaffPendingRequests, setShowStaffPendingRequests] = useState(
    () => staffRequestDrawer !== null,
  )
  const [demoPendingEquipment, setDemoPendingEquipment] = useState<DemoPendingEquipment>({
    paddles: 0,
    ballPacks: 0,
    trainingKitSlots: [],
    ballMachineSlots: [],
  })
  const [demoPendingEquipmentHandoff, setDemoPendingEquipmentHandoff] =
    useState<SavedEquipmentHandoff>({})
  const [staffRequestDraftOverrides, setStaffRequestDraftOverrides] =
    useState<StaffRequestDraftOverrides>({})
  const [staffBookingCourtId, setStaffBookingCourtId] = useState(1)
  const [staffBookingDate, setStaffBookingDate] = useState(date)
  const [staffBookingHours, setStaffBookingHours] = useState<number[]>([8])
  const [staffBlockStartHour, setStaffBlockStartHour] = useState(12)
  const [staffBlockEndHour, setStaffBlockEndHour] = useState(14)
  const [staffActionError, setStaffActionError] = useState('')
  const [staffBlocks, setStaffBlocks] = useState<StaffTimeBlock[]>([])
  const [staffSessions, setStaffSessions] = useState<StaffSession[]>([])
  const [staffSessionsReload, setStaffSessionsReload] = useState(0)
  const [staffSessionNotice, setStaffSessionNotice] = useState('')
  const [showAddSessionForm, setShowAddSessionForm] = useState(false)
  const [staffSessionError, setStaffSessionError] = useState('')
  const [staffSessionDraft, setStaffSessionDraft] = useState<StaffSessionDraft>({
    capacity: 8,
    startHour: 20,
    endHour: 22,
  })
  const [demoPendingStatus, setDemoPendingStatus] = useState<'Pending' | 'Confirmed' | 'Declined'>('Declined')
  const [requests, setRequests] = useState<DemoRequest[]>([])
  const [availabilityData, setAvailabilityData] = useState<{ date: string; courts: ApiCourt[] } | null>(null)
  const availability = availabilityData?.date === date ? availabilityData.courts : []
  const [dataError, setDataError] = useState('')
  const [bookingError, setBookingError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [lookupError, setLookupError] = useState('')
  const [staffUser, setStaffUser] = useState<string | null>(null)
  const [staffSessionChecked, setStaffSessionChecked] = useState(false)
  const [staffLoginError, setStaffLoginError] = useState('')
  const [staffLoggingIn, setStaffLoggingIn] = useState(false)
  const [courtId, setCourtId] = useState<number | null>(1)
  const [selected, setSelected] = useState<BookingSlot[]>([])
  const [equipment, setEquipment] = useState<EquipmentSelection>(emptyEquipmentSelection)
  const [hourlyEquipment, setHourlyEquipment] = useState<HourlyEquipmentSelection>(
    emptyHourlyEquipmentSelection,
  )
  const [playerName, setPlayerName] = useState('')
  const [mobile, setMobile] = useState('')
  const [confirmation, setConfirmation] = useState<DemoRequest | null>(null)
  const [showStatusLookup, setShowStatusLookup] = useState(false)
  const [lastSubmitted, setLastSubmitted] = useState<DemoRequest | null>(null)
  const [lookupReference, setLookupReference] = useState('')
  const [lookupMobile, setLookupMobile] = useState('')
  const [lookupResult, setLookupResult] = useState<DemoRequest | null | undefined>(undefined)
  const [sessionLookupResult, setSessionLookupResult] = useState<ApiSessionLookup | null>(null)
  const [skill, setSkill] = useState<SkillLevel>('All levels')
  const [sessionDate, setSessionDate] = useState(() => localDateString(new Date(Date.now() + 86400000)))
  const [sessionOpenId, setSessionOpenId] = useState<string | null>(null)
  const [sessionName, setSessionName] = useState('')
  const [sessionMobile, setSessionMobile] = useState('')
  const [sessionFormError, setSessionFormError] = useState('')
  const [sessionBusy, setSessionBusy] = useState(false)
  const [sessionCards, setSessionCards] = useState<SessionCard[]>([])
  const [sessionsState, setSessionsState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [sessionsReload, setSessionsReload] = useState(0)
  const [sessionResults, setSessionResults] = useState<
    Record<string, { reference: string; status: 'Pending' | 'Waitlisted'; message: string }>
  >({})

  const courts = courtSettings
  const equipmentOptions: Record<EquipmentKey, EquipmentOption> = {
    paddles: {
      id: 'paddles',
      label: 'Rental paddle',
      rate: inventorySettings.paddles.rate,
      unit: 'booking',
      stock: inventorySettings.paddles.stock,
    },
    ballPacks: {
      id: 'ballPacks',
      label: 'Ball pack',
      rate: inventorySettings.ballPacks.rate,
      unit: 'pack',
      stock: inventorySettings.ballPacks.stock,
    },
  }
  const hourlyEquipmentOptions: Record<HourlyEquipmentKey, HourlyEquipmentOption> = {
    trainingKits: {
      id: 'trainingKits',
      label: 'Training kit with cones and targets',
      rate: inventorySettings.trainingKits.rate,
      stock: inventorySettings.trainingKits.stock,
    },
    ballMachines: {
      id: 'ballMachines',
      label: 'Ball machine',
      rate: inventorySettings.ballMachines.rate,
      stock: inventorySettings.ballMachines.stock,
    },
  }
  const currentCourt = courtId === null ? null : courts.find((court) => court.id === courtId) ?? null
  const isWeekend = isWeekendDate(date)
  const courtTotal = selected.reduce((sum, slot) => sum + slot.rate, 0)
  const sortedSelectedSlots = [...selected].sort(
    (left, right) => left.hour - right.hour || left.courtId - right.courtId,
  )
  const equipmentTotal =
    equipment.paddles * inventorySettings.paddles.rate +
    equipment.ballPacks * inventorySettings.ballPacks.rate +
    hourlyEquipment.trainingKits.length * inventorySettings.trainingKits.rate +
    hourlyEquipment.ballMachines.length * inventorySettings.ballMachines.rate
  const total = courtTotal + equipmentTotal
  const staffDayRequests = requests.filter((request) => request.date === staffDate)
  const staffPendingRequests = staffDayRequests.filter((request) => request.status === 'Pending')
  const staffConfirmedRequests = staffDayRequests.filter((request) => request.status === 'Confirmed')
  const visibleStaffSessions = staffSessions.filter(
    (session) => !session.date || session.date === staffDate,
  )
  const staffCalendarEvents: StaffCalendarEvent[] = [
    ...staffDemoEvents
      .filter((event) => event.id !== 'demo-pending' || demoPendingStatus !== 'Declined')
      .map((event) =>
        event.id === 'demo-pending'
          ? {
              ...event,
              status: demoPendingStatus === 'Pending' ? ('Pending' as const) : ('Confirmed' as const),
              detail: `Mia Santos · ${demoPendingStatus}`,
            }
          : event,
      ),
    ...visibleStaffSessions.flatMap((session) => {
      const confirmedCount = session.participants.filter(
        (participant) => participant.status === 'Confirmed' || participant.status === 'Checked in',
      ).length
      return Array.from({ length: Math.max(0, session.endHour - session.startHour) }, (_, index) => {
        const hour = session.startHour + index
        return {
          id: `${session.id}-${hour}`,
          hour,
          courtId: session.courtId,
          title: session.title,
          detail: `${session.category} · Session`,
          gridDetail: `${confirmedCount}/${session.capacity} joined`,
          kind: 'session' as const,
        }
      })
    }),
    ...staffDayRequests
      .filter((request) => request.status === 'Pending' || request.status === 'Confirmed')
      .flatMap((request) =>
        request.slots.map((slot) => ({
          id: `${request.reference}-${slot.courtId}-${slot.hour}`,
          hour: slot.hour,
          courtId: slot.courtId,
          title: request.reference,
          detail: `${request.playerName} · ${request.status}`,
          kind: 'booking' as const,
          status: request.status as 'Pending' | 'Confirmed',
        })),
      ),
    ...staffBlocks
      .filter((block) => block.date === staffDate)
      .map((block) => ({
        id: block.id,
        hour: block.hour,
        courtId: block.courtId,
        title: 'Blocked time',
        detail: block.reason,
        kind: 'block' as const,
        status: 'Blocked' as const,
      })),
  ].sort((left, right) => left.hour - right.hour || left.courtId - right.courtId)
  const staffPendingCount =
    staffPendingRequests.length + (demoPendingStatus === 'Pending' ? 1 : 0)
  const reportHourlyRate = (reportCourtId: number) => {
    const reportCourt = courts.find((court) => court.id === reportCourtId)
    if (!reportCourt) return 0
    return isWeekendDate(staffDate) ? reportCourt.weekendRate : reportCourt.weekdayRate
  }
  const demoPendingRequest: DemoRequest = {
    reference: 'MPC-1002',
    date: staffDate,
    playerName: 'Mia Santos',
    mobile: '09185550142',
    slots: [{ courtId: 2, hour: 9, rate: reportHourlyRate(2) }],
    paddles: demoPendingEquipment.paddles,
    extras: {
      ballPacks: demoPendingEquipment.ballPacks,
      trainingKitSlots: demoPendingEquipment.trainingKitSlots,
      ballMachineSlots: demoPendingEquipment.ballMachineSlots,
    },
    total:
      reportHourlyRate(2) +
      demoPendingEquipment.paddles * inventorySettings.paddles.rate +
      demoPendingEquipment.ballPacks * inventorySettings.ballPacks.rate +
      demoPendingEquipment.trainingKitSlots.length * inventorySettings.trainingKits.rate +
      demoPendingEquipment.ballMachineSlots.length * inventorySettings.ballMachines.rate,
    status: demoPendingStatus,
    equipmentHandoff: demoPendingEquipmentHandoff,
  }
  const baseSelectedStaffRequest = staffRequestDrawer
    ? staffRequestDrawer.kind === 'demo'
      ? demoPendingRequest
      : requests.find((request) => request.reference === staffRequestDrawer.reference) ?? null
    : null
  const selectedRequestDraft =
    staffRequestDrawer?.kind === 'saved'
      ? staffRequestDraftOverrides[staffRequestDrawer.reference]
      : undefined
  const selectedStaffRequest = baseSelectedStaffRequest && selectedRequestDraft
    ? { ...baseSelectedStaffRequest, ...selectedRequestDraft }
    : baseSelectedStaffRequest
  const selectedPayments = selectedStaffRequest?.payments ?? []
  const selectedPaid = selectedPayments.reduce((sum, payment) => sum + payment.amount, 0)
  const selectedStaffRequestCourtTotal =
    selectedStaffRequest?.slots.reduce((sum, slot) => sum + slot.rate, 0) ?? 0
  const selectedStaffRequestEquipment = selectedStaffRequest
    ? [
        {
          id: 'paddles' as const,
          label: 'Rental paddle',
          count: selectedStaffRequest.paddles,
          unit: 'booking',
          ...inventorySettings.paddles,
        },
        {
          id: 'ballPacks' as const,
          label: 'Ball pack',
          count: selectedStaffRequest.extras?.ballPacks ?? 0,
          unit: 'pack',
          ...inventorySettings.ballPacks,
        },
        {
          id: 'trainingKits' as const,
          label: 'Training kit with cones and targets',
          count: Math.max(
            selectedStaffRequest.extras?.trainingKitSlots?.length ?? 0,
            selectedStaffRequest.extras?.trainingKits ?? 0,
          ),
          unit: 'hour',
          ...inventorySettings.trainingKits,
        },
        {
          id: 'ballMachines' as const,
          label: 'Ball machine',
          count: Math.max(
            selectedStaffRequest.extras?.ballMachineSlots?.length ?? 0,
            selectedStaffRequest.extras?.ballMachines ?? 0,
          ),
          unit: 'hour',
          ...inventorySettings.ballMachines,
        },
      ]
    : []
  const selectedStaffRequestCourtGroups = selectedStaffRequest?.slots.reduce<
    { courtId: number; slots: BookingSlot[]; subtotal: number }[]
  >((groups, slot) => {
    const group = groups.find((item) => item.courtId === slot.courtId)
    if (group) {
      group.slots.push(slot)
      group.subtotal += slot.rate
    } else {
      groups.push({ courtId: slot.courtId, slots: [slot], subtotal: slot.rate })
    }
    return groups
  }, []) ?? []
  const staffReportBookings: StaffReportRecord[] = [...staffDayRequests].sort(
    (left, right) => (left.slots[0]?.hour ?? 0) - (right.slots[0]?.hour ?? 0),
  )
  const staffReportConfirmedBookings = staffReportBookings.filter(
    (booking) => booking.status === 'Confirmed',
  )
  const staffReportConfirmedCourtHours = staffReportConfirmedBookings.reduce(
    (sum, booking) => sum + booking.slots.length,
    0,
  )
  const staffReportConfirmedValue = staffReportConfirmedBookings.reduce(
    (sum, booking) => sum + booking.total,
    0,
  )
  const staffReportPaymentsReceived = staffReportBookings.reduce(
    (sum, booking) => sum + (booking.payments ?? []).reduce((paid, payment) => paid + payment.amount, 0),
    0,
  )
  const staffReportRentalSales = staffReportConfirmedBookings.reduce((sum, booking) => {
    const courtCharges = booking.slots.reduce((slotTotal, slot) => slotTotal + slot.rate, 0)
    return sum + Math.max(0, booking.total - courtCharges)
  }, 0)
  const staffReportCheckedIn = visibleStaffSessions
    .filter((session) => session.category !== 'Private')
    .reduce(
      (sum, session) =>
        sum + session.participants.filter((participant) => participant.status === 'Checked in').length,
      0,
    )
  const staffReportHoursByCourt = courts.map((court) => ({
    ...court,
    hours: staffReportConfirmedBookings.reduce(
      (sum, booking) => sum + booking.slots.filter((slot) => slot.courtId === court.id).length,
      0,
    ),
  }))
  const staffReportHoursScale = Math.max(8, ...staffReportHoursByCourt.map((court) => court.hours))

  function changeDate(nextDate: string) {
    if (selected.length > 0) {
      const shouldClear = window.confirm(
        'Changing the date will remove all selected court times. Continue?',
      )
      if (!shouldClear) return
      setSelected([])
      setEquipment(emptyEquipmentSelection())
      setHourlyEquipment(emptyHourlyEquipmentSelection())
    }
    setDate(nextDate)
  }

  function changeEquipmentQuantity(id: EquipmentKey, change: -1 | 1) {
    const stock = equipmentOptions[id].stock
    if (change > 0 && !inventorySettings[id].available) return
    setEquipment((current) => ({
      ...current,
      [id]: Math.min(stock, Math.max(0, current[id] + change)),
    }))
  }

  function removeSelectedSlot(slot: Pick<BookingSlot, 'courtId' | 'hour'>) {
    const remaining = selected.filter((item) => !sameBookingSlot(item, slot))
    setSelected(remaining)
    if (remaining.length === 0) {
      setEquipment((current) => ({ ...current, beginnerBundle: false }))
    }
    setHourlyEquipment((current) => ({
      trainingKits: current.trainingKits.filter((item) => !sameBookingSlot(item, slot)),
      ballMachines: current.ballMachines.filter((item) => !sameBookingSlot(item, slot)),
    }))
  }

  function toggleBeginnerBundle() {
    if (selected.length === 0) return
    const paddleCount = Math.min(bundlePaddles, equipmentOptions.paddles.stock)
    const ballPackCount = Math.min(bundleBallPacks, equipmentOptions.ballPacks.stock)

    if (equipment.beginnerBundle) {
      setEquipment((current) => ({
        ...current,
        beginnerBundle: false,
        paddles: current.paddles === paddleCount ? 0 : current.paddles,
        ballPacks: current.ballPacks === ballPackCount ? 0 : current.ballPacks,
      }))
      return
    }

    setEquipment((current) => ({
      ...current,
      beginnerBundle: true,
      paddles: inventorySettings.paddles.available ? paddleCount : current.paddles,
      ballPacks: inventorySettings.ballPacks.available ? ballPackCount : current.ballPacks,
    }))
  }

  function toggleSlot(hour: number) {
    const activeCourt = currentCourt
    if (!activeCourt) return

    const alreadySelected = selected.some(
      (slot) => slot.courtId === activeCourt.id && slot.hour === hour,
    )
    if (alreadySelected) {
      removeSelectedSlot({ courtId: activeCourt.id, hour })
      return
    }

    setSelected((slots) => [
      ...slots,
      {
        courtId: activeCourt.id,
        hour,
        rate: isWeekend ? activeCourt.weekendRate : activeCourt.weekdayRate,
      },
    ])
  }

  function toggleHourlyEquipment(id: HourlyEquipmentKey, slot: BookingSlot) {
    setHourlyEquipment((current) => {
      const selectedSlots = current[id]
      const alreadySelected = selectedSlots.some((item) => sameBookingSlot(item, slot))
      if (alreadySelected) {
        return {
          ...current,
          [id]: selectedSlots.filter((item) => !sameBookingSlot(item, slot)),
        }
      }

      const isBookingSlotSelected = selected.some((item) => sameBookingSlot(item, slot))
      const option = hourlyEquipmentOptions[id]
      const equipmentInUse = selectedSlots.filter((item) => item.hour === slot.hour).length
      if (
        !isBookingSlotSelected ||
        !inventorySettings[id].available ||
        equipmentInUse >= option.stock
      ) return current

      return { ...current, [id]: [...selectedSlots, slot] }
    })
  }

  function statusFor(hour: number): SlotStatus | 'selected' | 'closed' {
    if (courtId === null) return 'available'

    const serverStatus = availability
      .find((court) => court.id === courtId)
      ?.slots.find((slot) => slot.hour === hour)?.status
    if (serverStatus === 'pending' || serverStatus === 'booked' || serverStatus === 'closed') {
      return serverStatus
    }
    const activeCourt = courts.find((court) => court.id === courtId)
    if (
      activeCourt?.availabilityMode === 'closed' ||
      (activeCourt?.availabilityMode === 'custom' &&
        (hour < activeCourt.openHour || hour >= activeCourt.closeHour))
    ) {
      return 'closed'
    }
    if (selected.some((slot) => slot.courtId === courtId && slot.hour === hour)) {
      return 'selected'
    }
    const isPast =
      date === today &&
      hour <= Number(
        new Intl.DateTimeFormat('en-US', {
          timeZone: 'Asia/Manila',
          hour: 'numeric',
          hourCycle: 'h23',
        }).format(new Date()),
      )
    if (isPast) return 'closed'
    return 'available'
  }

  const applyAvailability = useCallback((forDate: string, apiCourts: ApiCourt[]) => {
    setAvailabilityData({ date: forDate, courts: apiCourts })
    setCourtSettings(courtsFromApi(apiCourts))
    setDataError('')
  }, [])

  const loadAvailability = useCallback(async (forDate: string) => {
    try {
      const result = await api.courts(forDate)
      applyAvailability(forDate, result.courts)
      return result.courts
    } catch (error) {
      setDataError(errorMessage(error))
      return null
    }
  }, [applyAvailability])

  const applyStaffData = useCallback((data: Awaited<ReturnType<typeof fetchStaffData>>) => {
    setRequests(data.requests)
    setStaffBlocks(data.blocks)
  }, [])

  const handleStaffDataError = useCallback((error: unknown) => {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      setStaffUser(null)
    } else {
      setStaffActionError(errorMessage(error))
    }
  }, [])

  const loadStaffData = useCallback(async () => {
    try {
      applyStaffData(await fetchStaffData())
    } catch (error) {
      handleStaffDataError(error)
    }
  }, [applyStaffData, handleStaffDataError])

  useEffect(() => {
    let cancelled = false
    Promise.all([api.venue(), api.equipment()])
      .then(([venue, items]) => {
        if (cancelled) return
        setVenueProfile((current) => venueFromApi(venue, current))
        setVenueProfileDraft((current) => venueFromApi(venue, current))
        setInventorySettings((current) => inventoryFromApi(items, current))
      })
      .catch((error) => {
        if (!cancelled) setDataError(errorMessage(error))
      })
    api
      .staffSession()
      .then((session) => {
        if (!cancelled) setStaffUser(session.username)
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setStaffSessionChecked(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    api
      .courts(date)
      .then((result) => {
        if (!cancelled) applyAvailability(date, result.courts)
      })
      .catch((error) => {
        if (!cancelled) setDataError(errorMessage(error))
      })
    return () => {
      cancelled = true
    }
  }, [date, applyAvailability])

  useEffect(() => {
    if (page !== 'open-play' && page !== 'coaching') return
    let cancelled = false
    api
      .sessions(page === 'open-play' ? 'open_play' : 'coaching')
      .then((items) => {
        if (cancelled) return
        setSessionCards(items.map(sessionCardFromApi))
        setSessionsState('ready')
      })
      .catch(() => {
        if (!cancelled) setSessionsState('error')
      })
    return () => {
      cancelled = true
    }
  }, [page, sessionsReload])

  useEffect(() => {
    setInventoryDrafts(createInventoryDrafts(inventorySettings))
  }, [inventorySettings])

  useEffect(() => {
    if (!staffUser) return
    let cancelled = false
    api
      .staffEquipment()
      .then((items) => {
        if (!cancelled) setInventorySettings((current) => inventoryFromApi(items, current))
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [staffUser])

  useEffect(() => {
    if (!staffUser) return
    let cancelled = false
    api
      .staffSessions(staffDate)
      .then((items) => {
        if (!cancelled) setStaffSessions(items.map(staffSessionFromApi))
      })
      .catch((error) => {
        if (!cancelled) handleStaffDataError(error)
      })
    return () => {
      cancelled = true
    }
  }, [staffUser, staffDate, staffSessionsReload, handleStaffDataError])

  useEffect(() => {
    if (!staffUser) return
    let cancelled = false
    const refresh = () =>
      fetchStaffData()
        .then((data) => {
          if (!cancelled) applyStaffData(data)
        })
        .catch((error) => {
          if (!cancelled) handleStaffDataError(error)
        })
    void refresh()
    const timer = window.setInterval(refresh, 15000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [staffUser, applyStaffData, handleStaffDataError])

  async function submitRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (selected.length === 0 || submitting) return

    const toApiSlot = (slot: BookingSlot) => ({ court_id: slot.courtId, hour: slot.hour })
    const equipmentPayload: ApiBookingPayload['equipment'] = []
    if (equipment.paddles > 0) {
      equipmentPayload.push({ item: 'paddles', quantity: equipment.paddles })
    }
    if (equipment.ballPacks > 0) {
      equipmentPayload.push({ item: 'ball_packs', quantity: equipment.ballPacks })
    }
    if (equipment.beginnerBundle) {
      equipmentPayload.push({ item: 'beginner_bundle', quantity: 1 })
    }
    if (hourlyEquipment.trainingKits.length > 0) {
      equipmentPayload.push({
        item: 'training_kit',
        quantity: hourlyEquipment.trainingKits.length,
        slots: hourlyEquipment.trainingKits.map(toApiSlot),
      })
    }
    if (hourlyEquipment.ballMachines.length > 0) {
      equipmentPayload.push({
        item: 'ball_machine',
        quantity: hourlyEquipment.ballMachines.length,
        slots: hourlyEquipment.ballMachines.map(toApiSlot),
      })
    }

    setSubmitting(true)
    setBookingError('')
    try {
      const saved = await api.createBooking({
        date,
        player_name: playerName.trim(),
        mobile: mobile.trim(),
        slots: selected.map(toApiSlot),
        equipment: equipmentPayload,
        quoted_total: total.toFixed(2),
      })
      const submitted = bookingFromApi(saved)
      setConfirmation(submitted)
      setLastSubmitted(submitted)
      setLookupResult(undefined)
      setShowStatusLookup(false)
      setSelected([])
      setEquipment(emptyEquipmentSelection())
      setHourlyEquipment(emptyHourlyEquipmentSelection())
      setPlayerName('')
      setMobile('')
      void loadAvailability(date)
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        const code = error.body.code
        const lost = (error.body.unavailable_slots as { court_id: number; hour: number }[] | undefined) ?? []
        if (code === 'quote_changed') {
          const items = await api.equipment().catch(() => null)
          if (items) setInventorySettings((current) => inventoryFromApi(items, current))
          const refreshed = await loadAvailability(date)
          if (refreshed) {
            setSelected((current) =>
              current.map((slot) => {
                const court = refreshed.find((item) => item.id === slot.courtId)
                return court ? { ...slot, rate: Number(court.rate) } : slot
              }),
            )
          }
          setBookingError(
            'Prices changed since you made your selection. Your selections were kept; review the updated total, then submit again.',
          )
        } else if (lost.length > 0) {
          lost.forEach((slot) => removeSelectedSlot({ courtId: slot.court_id, hour: slot.hour }))
          await loadAvailability(date)
          setBookingError(
            'Some court times were just taken and were removed from your selection. Nothing was saved — pick other times and submit again.',
          )
        } else {
          setBookingError(`${error.message} Nothing was saved — revise your request and try again.`)
        }
      } else {
        setBookingError(errorMessage(error))
      }
    } finally {
      setSubmitting(false)
    }
  }

  async function checkRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setLookupError('')
    setSessionLookupResult(null)
    try {
      const booking = await api.lookupBooking(lookupReference.trim(), lookupMobile.trim())
      setLookupResult(bookingFromApi(booking))
    } catch (error) {
      if (error instanceof ApiError && (error.status === 404 || error.status === 400)) {
        try {
          const registration = await api.lookupSession(lookupReference.trim(), lookupMobile.trim())
          setSessionLookupResult(registration)
          setLookupResult(undefined)
          return
        } catch {
          // fall through to the not-found message
        }
        setLookupResult(null)
      } else {
        setLookupResult(undefined)
        setLookupError(errorMessage(error))
      }
    }
  }

  function changePage(nextPage: Page) {
    setPage(nextPage)
    setConfirmation(null)
  }

  function changePerspective(nextPerspective: Perspective) {
    setPerspective(nextPerspective)
    setPage(nextPerspective === 'staff' ? 'staff' : 'booking')
    setConfirmation(null)
    setShowStatusLookup(false)
    setLookupResult(undefined)
  }

  function openStaffRequestDrawer(selection: StaffRequestSelection) {
    sessionStorage.setItem(
      staffRequestDrawerSessionKey,
      selection.kind === 'demo' ? 'demo' : `saved:${selection.reference}`,
    )
    setStaffRequestDrawer(selection)
  }

  function closeStaffRequestDrawer() {
    sessionStorage.removeItem(staffRequestDrawerSessionKey)
    setStaffRequestDrawer(null)
    setRescheduleOpen(false)
    setDrawerNotice('')
    setPaymentAmount('')
    setPaymentNote('')
  }

  async function toggleBookingCheckIn(request: DemoRequest) {
    try {
      await api.staffCheckIn(request.reference, !request.checkedIn)
      await loadStaffData()
      setDrawerNotice('')
    } catch (error) {
      setDrawerNotice(errorMessage(error))
    }
  }

  async function recordStaffPayment(reference: string) {
    const amount = Number(paymentAmount)
    if (!Number.isFinite(amount) || amount <= 0) {
      setDrawerNotice('Enter a payment amount greater than zero.')
      return
    }
    const balance = Math.max((selectedStaffRequest?.total ?? 0) - selectedPaid, 0)
    const change = paymentMethod === 'Cash' && amount > balance && balance > 0 ? amount - balance : 0
    const recorded = change > 0 ? balance : amount
    try {
      await api.staffRecordPayment(reference, {
        method: paymentMethodKeys[paymentMethod] ?? 'other',
        amount: recorded.toFixed(2),
        note: paymentNote.trim(),
      })
      await loadStaffData()
      setPaymentAmount('')
      setPaymentNote('')
      setDrawerNotice(change > 0 ? `Recorded ₱${recorded.toLocaleString()}. Give ₱${change.toLocaleString()} change.` : '')
    } catch (error) {
      setDrawerNotice(errorMessage(error))
    }
  }

  async function updateRequestStatus(reference: string, status: DemoRequest['status']) {
    const action = { Confirmed: 'confirm', Declined: 'decline', Cancelled: 'cancel' }[
      status as 'Confirmed' | 'Declined' | 'Cancelled'
    ] as 'confirm' | 'decline' | 'cancel' | undefined
    if (!action) return false
    try {
      await api.staffAction(reference, action)
      setStaffActionError('')
      await loadStaffData()
      void loadAvailability(date)
      return true
    } catch (error) {
      setStaffActionError(errorMessage(error))
      await loadStaffData()
      return false
    }
  }

  function updateStaffRequestEquipment(
    request: DemoRequest,
    equipmentId: InventoryId,
    change: 1 | -1,
    targetSlot?: BookingSlot,
  ): DemoRequest | null {
    const rate = inventorySettings[equipmentId].rate
    if (equipmentId === 'paddles') {
      const paddles = request.paddles + change
      if (paddles < 0) return null
      return {
        ...request,
        paddles,
        equipmentHandoff: { ...request.equipmentHandoff, paddles: undefined },
        total: request.total + change * rate,
      }
    }

    if (equipmentId === 'ballPacks') {
      const ballPacks = (request.extras?.ballPacks ?? 0) + change
      if (ballPacks < 0) return null
      return {
        ...request,
        extras: { ...request.extras, ballPacks },
        equipmentHandoff: { ...request.equipmentHandoff, ballPacks: undefined },
        total: request.total + change * rate,
      }
    }

    const isTrainingKit = equipmentId === 'trainingKits'
    const slotKey = isTrainingKit ? 'trainingKitSlots' : 'ballMachineSlots'
    const quantityKey = isTrainingKit ? 'trainingKits' : 'ballMachines'
    const slots = request.extras?.[slotKey] ?? []
    const quantity = Math.max(slots.length, request.extras?.[quantityKey] ?? 0)
    if (quantity + change < 0) return null

    if (change > 0) {
      const slot =
        targetSlot ??
        request.slots.find(
          (bookingSlot) =>
            !slots.some((assignedSlot) => sameBookingSlot(bookingSlot, assignedSlot)),
        )
      if (!slot || !request.slots.some((bookingSlot) => sameBookingSlot(bookingSlot, slot))) {
        return null
      }
      if (slots.some((assignedSlot) => sameBookingSlot(assignedSlot, slot))) return null
      return {
        ...request,
        extras: {
          ...request.extras,
          [slotKey]: [...slots, slot],
          [quantityKey]: quantity + 1,
        },
        equipmentHandoff: { ...request.equipmentHandoff, [equipmentId]: undefined },
        total: request.total + rate,
      }
    }

    const slotToRemove = targetSlot ?? slots[slots.length - 1]
    const updatedSlots = slotToRemove
      ? slots.filter((slot) => !sameBookingSlot(slot, slotToRemove))
      : slots
    return {
      ...request,
      extras: {
        ...request.extras,
        [slotKey]: updatedSlots,
        [quantityKey]: quantity - 1,
      },
      equipmentHandoff: { ...request.equipmentHandoff, [equipmentId]: undefined },
      total: request.total - rate,
    }
  }

  function adjustStaffRequestEquipment(
    equipmentId: InventoryId,
    change: 1 | -1,
    targetSlot?: BookingSlot,
  ) {
    if (!selectedStaffRequest || !staffRequestDrawer) return

    const equipmentOption = selectedStaffRequestEquipment.find((item) => item.id === equipmentId)
    if (!equipmentOption) return
    if (
      change > 0 &&
      (!equipmentOption.available || equipmentOption.count >= equipmentOption.stock)
    ) {
      return
    }

    const updatedRequest = updateStaffRequestEquipment(
      selectedStaffRequest,
      equipmentId,
      change,
      targetSlot,
    )
    if (!updatedRequest) return

    if (staffRequestDrawer.kind === 'demo') {
      setDemoPendingEquipment({
        paddles: updatedRequest.paddles,
        ballPacks: updatedRequest.extras?.ballPacks ?? 0,
        trainingKitSlots: updatedRequest.extras?.trainingKitSlots ?? [],
        ballMachineSlots: updatedRequest.extras?.ballMachineSlots ?? [],
      })
      setDemoPendingEquipmentHandoff(updatedRequest.equipmentHandoff ?? {})
      return
    }

    void changeSavedEquipment(staffRequestDrawer.reference, equipmentId, change, targetSlot)
  }

  async function changeSavedEquipment(
    reference: string,
    equipmentId: InventoryId,
    change: 1 | -1,
    targetSlot?: BookingSlot,
  ) {
    const slot =
      targetSlot ??
      (equipmentId === 'trainingKits' || equipmentId === 'ballMachines'
        ? (change > 0
            ? selectedStaffRequest?.slots.find(
                (bookingSlot) =>
                  !(
                    selectedStaffRequest.extras?.[
                      equipmentId === 'trainingKits' ? 'trainingKitSlots' : 'ballMachineSlots'
                    ] ?? []
                  ).some((assigned) => sameBookingSlot(assigned, bookingSlot)),
              )
            : (
                selectedStaffRequest?.extras?.[
                  equipmentId === 'trainingKits' ? 'trainingKitSlots' : 'ballMachineSlots'
                ] ?? []
              ).at(-1))
        : undefined)
    try {
      await api.staffEquipmentChange(reference, {
        item: serverKeyByEquipmentId[equipmentId],
        action: change > 0 ? 'add' : 'remove',
        court_id: slot?.courtId,
        hour: slot?.hour,
      })
      await loadStaffData()
      setDrawerNotice('')
    } catch (error) {
      setDrawerNotice(errorMessage(error))
    }
  }

  async function markStaffRequestEquipment(equipmentId: InventoryId) {
    if (!selectedStaffRequest || !staffRequestDrawer) return
    const status =
      selectedStaffRequest.equipmentHandoff?.[equipmentId] === 'Issued'
        ? 'Returned'
        : 'Issued'
    const updatedRequest: DemoRequest = {
      ...selectedStaffRequest,
      equipmentHandoff: {
        ...selectedStaffRequest.equipmentHandoff,
        [equipmentId]: status,
      },
    }

    if (staffRequestDrawer.kind === 'demo') {
      setDemoPendingEquipmentHandoff(updatedRequest.equipmentHandoff ?? {})
      return
    }

    try {
      await api.staffEquipmentHandoff(
        staffRequestDrawer.reference,
        serverKeyByEquipmentId[equipmentId],
        status === 'Returned' ? 'returned' : 'issued',
      )
      await loadStaffData()
      setDrawerNotice('')
    } catch (error) {
      setDrawerNotice(errorMessage(error))
    }
  }

  async function cancelStaffBooking() {
    if (!staffRequestDrawer || staffRequestDrawer.kind !== 'saved') return
    const saved = await updateRequestStatus(staffRequestDrawer.reference, 'Cancelled')
    if (saved) closeStaffRequestDrawer()
  }

  async function loadRescheduleCourts(forDate: string) {
    try {
      const result = await api.courts(forDate)
      setRescheduleCourts(result.courts)
      setRescheduleError('')
    } catch (error) {
      setRescheduleError(errorMessage(error))
    }
  }

  function openReschedule() {
    if (!selectedStaffRequest) return
    setRescheduleDate(selectedStaffRequest.date)
    setRescheduleCourtId(selectedStaffRequest.slots[0]?.courtId ?? courts[0]?.id ?? 1)
    setRescheduleSlots(selectedStaffRequest.slots.map((slot) => ({ courtId: slot.courtId, hour: slot.hour })))
    setRescheduleCourts([])
    setRescheduleError('')
    setDrawerNotice('')
    setRescheduleOpen(true)
    void loadRescheduleCourts(selectedStaffRequest.date)
  }

  function closeReschedule() {
    setRescheduleOpen(false)
    setRescheduleError('')
  }

  function changeRescheduleDate(value: string) {
    if (!value) return
    setRescheduleDate(value)
    setRescheduleSlots([])
    void loadRescheduleCourts(value)
  }

  function rescheduleConflict(courtId: number, hour: number) {
    const courtName = courts.find((court) => court.id === courtId)?.name ?? 'Court'
    const range = `${formatHour(hour)}–${formatHour(hour + 1)}`
    const reference = selectedStaffRequest?.reference
    const owner = requests.find(
      (request) =>
        request.reference !== reference &&
        request.date === rescheduleDate &&
        (request.status === 'Pending' || request.status === 'Confirmed') &&
        request.slots.some((slot) => slot.courtId === courtId && slot.hour === hour),
    )
    const block = staffBlocks.find(
      (item) => item.date === rescheduleDate && item.courtId === courtId && item.hour === hour,
    )
    const detail = owner
      ? ` (${owner.reference})`
      : block
        ? ` (blocked: ${block.reason})`
        : ' (unavailable)'
    return `No changes made. Conflict: ${courtName} ${range}${detail}`
  }

  function toggleRescheduleSlot(courtId: number, hour: number, available = true) {
    if (!available) {
      setRescheduleError(rescheduleConflict(courtId, hour))
      return
    }
    setRescheduleError('')
    setRescheduleSlots((current) =>
      current.some((slot) => slot.courtId === courtId && slot.hour === hour)
        ? current.filter((slot) => !(slot.courtId === courtId && slot.hour === hour))
        : [...current, { courtId, hour }],
    )
  }

  async function saveReschedule() {
    if (!selectedStaffRequest) return
    if (rescheduleSlots.length === 0) {
      setRescheduleError('Choose at least one court time.')
      return
    }
    setRescheduleBusy(true)
    try {
      const reference = selectedStaffRequest.reference
      await api.staffReschedule(reference, {
        date: rescheduleDate,
        slots: rescheduleSlots.map((slot) => ({ court_id: slot.courtId, hour: slot.hour })),
      })
      setStaffRequestDraftOverrides((current) => {
        const remaining = { ...current }
        delete remaining[reference]
        return remaining
      })
      await loadStaffData()
      void loadAvailability(date)
      setRescheduleOpen(false)
      setDrawerNotice('Booking rescheduled.')
    } catch (error) {
      setRescheduleError(errorMessage(error))
    } finally {
      setRescheduleBusy(false)
    }
  }

  async function resolveStaffRequest(status: 'Confirmed' | 'Declined') {
    if (!staffRequestDrawer) return
    if (staffRequestDrawer.kind === 'demo') {
      setDemoPendingStatus(status)
    } else {
      const reference = staffRequestDrawer.reference
      const saved = await updateRequestStatus(reference, status)
      if (!saved) return
      setStaffRequestDraftOverrides((current) => {
        const remaining = { ...current }
        delete remaining[reference]
        return remaining
      })
    }
    closeStaffRequestDrawer()
  }

  async function saveVenueProfileForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const profile: VenueProfile = {
      ...venueProfileDraft,
      name: venueProfileDraft.name.trim(),
      initials: venueProfileDraft.initials.trim().slice(0, 4).toUpperCase(),
      location: venueProfileDraft.location.trim(),
      bookingLink: venueProfileDraft.bookingLink.trim(),
      description: venueProfileDraft.description.trim(),
    }

    if (!profile.name || !profile.initials || !profile.location || !profile.bookingLink || !profile.description) {
      setVenueProfileError('Complete the venue name, initials, location, booking link, and description.')
      return
    }

    try {
      const saved = await api.staffUpdateVenue({
        name: profile.name,
        initials: profile.initials,
        location: profile.location,
        booking_link: profile.bookingLink,
        description: profile.description,
        show_open_play: profile.showOpenPlay,
        show_coaching: profile.showCoaching,
      })
      const next = venueFromApi(saved, profile)
      setVenueProfile(next)
      setVenueProfileDraft(next)
      setVenueProfileError('')
    } catch (error) {
      setVenueProfileError(errorMessage(error))
    }
  }

  async function persistCourt(
    courtIdValue: number,
    payload: Parameters<typeof api.staffUpdateCourt>[1],
  ) {
    try {
      await api.staffUpdateCourt(courtIdValue, payload)
      const refreshed = await loadAvailability(date)
      if (refreshed) reconcileCourtSelections(courtsFromApi(refreshed))
      setCourtSettingsErrors((current) => ({ ...current, [courtIdValue]: '' }))
    } catch (error) {
      setCourtSettingsErrors((current) => ({ ...current, [courtIdValue]: errorMessage(error) }))
    }
  }

  function updateCourtAvailability(courtIdValue: number, availabilityMode: Court['availabilityMode']) {
    const court = courts.find((item) => item.id === courtIdValue)
    void persistCourt(courtIdValue, {
      operating_mode: availabilityMode === 'open' ? 'all_day' : availabilityMode,
      ...(availabilityMode === 'custom' && court
        ? { opens_at_hour: court.openHour, closes_at_hour: court.closeHour }
        : {}),
    })
  }

  function updateCourtHours(
    courtIdValue: number,
    field: 'openHour' | 'closeHour',
    value: number,
  ) {
    const court = courts.find((item) => item.id === courtIdValue)
    if (!court) return
    const openHour = field === 'openHour' ? value : court.openHour
    const closeHour = field === 'closeHour' ? value : court.closeHour
    if (openHour >= closeHour) {
      setCourtSettingsErrors((current) => ({
        ...current,
        [courtIdValue]: 'Closing time must be later than opening time.',
      }))
      return
    }
    void persistCourt(courtIdValue, { opens_at_hour: openHour, closes_at_hour: closeHour })
  }

  function reconcileCourtSelections(updatedCourts: Court[]) {
    setSelected((current) => current.filter((slot) => isSlotAllowedByCourtSettings(slot, updatedCourts)))
    setHourlyEquipment((current) => ({
      trainingKits: current.trainingKits.filter((slot) => isSlotAllowedByCourtSettings(slot, updatedCourts)),
      ballMachines: current.ballMachines.filter((slot) => isSlotAllowedByCourtSettings(slot, updatedCourts)),
    }))
  }

  function saveCourtRates(event: FormEvent<HTMLFormElement>, courtIdValue: number) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const weekdayRate = Number(formData.get('weekdayRate'))
    const weekendRate = Number(formData.get('weekendRate'))
    if (
      !Number.isInteger(weekdayRate) ||
      weekdayRate < 0 ||
      !Number.isInteger(weekendRate) ||
      weekendRate < 0
    ) {
      setCourtSettingsErrors((current) => ({
        ...current,
        [courtIdValue]: 'Rates must be non-negative whole numbers.',
      }))
      return
    }

    void persistCourt(courtIdValue, {
      weekday_rate: weekdayRate.toFixed(2),
      weekend_rate: weekendRate.toFixed(2),
    })
  }

  function updateInventoryDraft(id: InventoryId, field: InventoryField, value: string) {
    setInventoryDrafts((current) => ({
      ...current,
      [id]: { ...current[id], [field]: value },
    }))
  }

  const inventoryKeys: Record<InventoryId, string> = {
    paddles: 'paddles',
    ballPacks: 'ball_packs',
    trainingKits: 'training_kit',
    ballMachines: 'ball_machine',
  }

  async function persistInventory(
    id: InventoryId,
    payload: Parameters<typeof api.staffUpdateEquipment>[1],
  ) {
    try {
      const saved = await api.staffUpdateEquipment(inventoryKeys[id], payload)
      const updatedSettings: InventorySettings = {
        ...inventorySettings,
        [id]: { rate: Number(saved.rate), stock: saved.stock, available: saved.is_available },
      }
      setInventorySettings(updatedSettings)
      reconcileInventorySelections(updatedSettings)
      setInventoryDrafts((current) => ({
        ...current,
        [id]: { rate: String(updatedSettings[id].rate), stock: String(updatedSettings[id].stock) },
      }))
      setInventoryErrors((current) => ({ ...current, [id]: '' }))
    } catch (error) {
      setInventoryErrors((current) => ({ ...current, [id]: errorMessage(error) }))
    }
  }

  function saveInventoryField(id: InventoryId, field: InventoryField) {
    const value = Number(inventoryDrafts[id][field])
    if (!Number.isInteger(value) || value < 0) {
      setInventoryErrors((current) => ({ ...current, [id]: 'Enter a non-negative whole number.' }))
      return
    }
    if (inventorySettings[id][field] === value) return
    void persistInventory(id, field === 'rate' ? { rate: value.toFixed(2) } : { stock: value })
  }

  function updateInventoryAvailability(id: InventoryId, available: boolean) {
    void persistInventory(id, { is_available: available })
  }

  function reconcileInventorySelections(settings: InventorySettings) {
    setEquipment((current) => ({
      ...current,
      paddles: settings.paddles.available ? Math.min(current.paddles, settings.paddles.stock) : 0,
      ballPacks: settings.ballPacks.available ? Math.min(current.ballPacks, settings.ballPacks.stock) : 0,
    }))
    setHourlyEquipment((current) => ({
      trainingKits: settings.trainingKits.available
        ? trimSlotsToStock(current.trainingKits, settings.trainingKits.stock)
        : [],
      ballMachines: settings.ballMachines.available
        ? trimSlotsToStock(current.ballMachines, settings.ballMachines.stock)
        : [],
    }))
  }

  function openStaffDialog(
    dialog: 'booking' | 'block' | 'requests',
    bookingPreset?: { courtId: number; hour: number },
  ) {
    setStaffActionError('')
    if (dialog === 'booking') {
      const preset = bookingPreset ?? { courtId: 1, hour: 8 }
      setStaffBookingCourtId(preset.courtId)
      setStaffBookingDate(staffDate)
      setStaffBookingHours(
        getStaffSlotStatus(staffDate, preset.courtId, preset.hour) === 'available'
          ? [preset.hour]
          : [],
      )
    }
    if (dialog === 'block') {
      setStaffBlockStartHour(12)
      setStaffBlockEndHour(14)
    }
    setStaffDialog(dialog)
  }

  function getStaffSlotStatus(
    dateValue: string,
    courtIdValue: number,
    hourValue: number,
  ): SlotStatus | 'closed' {
    const court = courts.find((item) => item.id === courtIdValue)
    if (
      !court ||
      court.availabilityMode === 'closed' ||
      (court.availabilityMode === 'custom' &&
        (hourValue < court.openHour || hourValue >= court.closeHour))
    ) {
      return 'closed'
    }

    const savedBooking = requests.find(
      (request) =>
        request.date === dateValue &&
        (request.status === 'Pending' || request.status === 'Confirmed') &&
        request.slots.some((slot) => slot.courtId === courtIdValue && slot.hour === hourValue),
    )
    if (savedBooking) return savedBooking.status === 'Pending' ? 'pending' : 'booked'

    const timeBlock = staffBlocks.some(
      (block) =>
        block.date === dateValue &&
        block.courtId === courtIdValue &&
        block.hour === hourValue,
    )
    if (timeBlock) return 'closed'

    const occupiedBySession = staffSessions.some(
      (session) =>
        (!session.date || session.date === dateValue) &&
        session.courtId === courtIdValue &&
        hourValue >= session.startHour &&
        hourValue < session.endHour,
    )
    if (occupiedBySession) return 'booked'

    if (dateValue === staffDate) {
      const demoBooking = staffDemoEvents.find(
        (booking) =>
          booking.courtId === courtIdValue &&
          booking.hour === hourValue &&
          (booking.id !== 'demo-pending' || demoPendingStatus !== 'Declined'),
      )
      if (demoBooking) {
        return demoBooking.id === 'demo-pending' && demoPendingStatus === 'Pending'
          ? 'pending'
          : 'booked'
      }

      const unavailableStatus = unavailable[courtIdValue]?.[hourValue]
      if (unavailableStatus) return unavailableStatus
    }

    return 'available'
  }

  function toggleStaffBookingHour(hourValue: number) {
    if (getStaffSlotStatus(staffBookingDate, staffBookingCourtId, hourValue) !== 'available') return
    setStaffBookingHours((current) =>
      current.includes(hourValue)
        ? current.filter((hour) => hour !== hourValue)
        : [...current, hourValue].sort((left, right) => left - right),
    )
  }

  function addStaffBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const dateValue = String(formData.get('date') ?? '')
    const playerNameValue = String(formData.get('playerName') ?? '').trim()
    const mobileValue = String(formData.get('mobile') ?? '').trim()
    const courtIdValue = Number(formData.get('courtId'))
    const sourceValue = formData.get('source')
    const court = courts.find((item) => item.id === courtIdValue)

    if (
      !dateValue ||
      !playerNameValue ||
      !mobileValue ||
      !court ||
      !['Walk-in', 'Phone', 'Facebook', 'Other'].includes(String(sourceValue)) ||
      staffBookingHours.length === 0
    ) {
      setStaffActionError('Enter the player details and choose at least one valid time slot.')
      return
    }

    if (
      staffBookingHours.some(
        (hour) => getStaffSlotStatus(dateValue, court.id, hour) !== 'available',
      )
    ) {
      setStaffActionError('One or more selected times are no longer available. Review your selection.')
      return
    }

    const apiSource = sourceValues[sourceValue as keyof typeof sourceValues]
    api
      .staffCreateBooking({
        date: dateValue,
        player_name: playerNameValue,
        mobile: mobileValue,
        source: apiSource,
        slots: staffBookingHours.map((hour) => ({ court_id: court.id, hour })),
      })
      .then(async () => {
        await loadStaffData()
        void loadAvailability(date)
        setStaffDate(dateValue)
        setStaffBookingHours([])
        setStaffActionError('')
        setStaffDialog(null)
      })
      .catch(async (error) => {
        await loadStaffData()
        setStaffActionError(
          error instanceof ApiError && error.status === 409
            ? 'One or more selected times are no longer available. Review your selection.'
            : error instanceof ApiError && error.status === 400
              ? 'Check the player name and mobile number (7–15 digits).'
              : errorMessage(error),
        )
      })
  }

  function addStaffBlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const dateValue = String(formData.get('date') ?? '')
    const courtIdValue = Number(formData.get('courtId'))
    const startHourValue = Number(formData.get('startHour'))
    const endHourValue = Number(formData.get('endHour'))
    const reason = String(formData.get('reason') ?? '').trim()
    const court = courts.find((item) => item.id === courtIdValue)

    if (
      !dateValue ||
      !court ||
      !Number.isInteger(startHourValue) ||
      startHourValue < 0 ||
      startHourValue > 23 ||
      !Number.isInteger(endHourValue) ||
      endHourValue < 1 ||
      endHourValue > 24 ||
      endHourValue <= startHourValue ||
      !reason
    ) {
      setStaffActionError('Choose a valid date, court, time range, and reason for the block.')
      return
    }

    const blockHours = Array.from(
      { length: endHourValue - startHourValue },
      (_, index) => startHourValue + index,
    )
    if (blockHours.some((hour) => getStaffSlotStatus(dateValue, court.id, hour) !== 'available')) {
      setStaffActionError('The selected block overlaps an existing booking or unavailable time.')
      return
    }

    api
      .staffCreateBlock({
        court_id: court.id,
        date: dateValue,
        start_hour: startHourValue,
        end_hour: endHourValue,
        reason,
      })
      .then(async () => {
        await loadStaffData()
        void loadAvailability(date)
        setStaffDate(dateValue)
        setStaffActionError('')
        setStaffDialog(null)
      })
      .catch(async (error) => {
        await loadStaffData()
        setStaffActionError(
          error instanceof ApiError && error.status === 409
            ? 'The selected block overlaps an existing booking or unavailable time.'
            : errorMessage(error),
        )
      })
  }

  async function removeStaffBlock(id: string) {
    try {
      await api.staffDeleteBlock(Number(id))
      await loadStaffData()
      void loadAvailability(date)
      setStaffActionError('')
    } catch (error) {
      setStaffActionError(errorMessage(error))
    }
  }

  async function runStaffRegistrationAction(
    sessionId: string,
    participantId: string,
    action: 'confirm' | 'decline' | 'check_in' | 'undo_check_in' | 'release' | 'promote',
  ) {
    try {
      const updated = staffSessionFromApi(await api.staffRegistrationAction(Number(participantId), action))
      setStaffSessions((current) => current.map((session) => (session.id === sessionId ? updated : session)))
      setStaffSessionNotice('')
    } catch (error) {
      setStaffSessionNotice(errorMessage(error))
      setStaffSessionsReload((count) => count + 1)
    }
  }

  async function cancelStaffSession(sessionId: string) {
    try {
      await api.staffDeleteSession(Number(sessionId))
      setStaffSessions((current) => current.filter((session) => session.id !== sessionId))
      setStaffSessionNotice('')
    } catch (error) {
      setStaffSessionNotice(errorMessage(error))
    }
  }

  function toggleStaffSessionForm() {
    setStaffSessionError('')
    if (!showAddSessionForm) {
      setStaffSessionDraft({ capacity: 8, startHour: 20, endHour: 22 })
    }
    setShowAddSessionForm(!showAddSessionForm)
  }

  async function addStaffSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const categoryOptions: StaffSessionCategory[] = ['Open play', 'Clinic', 'Private']
    const skillOptions: SkillLevel[] = ['All levels', 'Beginner', 'Intermediate', 'Advanced']
    const category = categoryOptions.find((option) => option === formData.get('category'))
    const skillLevel = skillOptions.find((option) => option === formData.get('skillLevel'))
    const title = String(formData.get('title') ?? '').trim()
    const courtIdValue = Number(formData.get('courtId'))
    const capacity = Number(formData.get('capacity'))
    const price = Number(formData.get('price'))
    const startHour = Number(formData.get('startHour'))
    const endHour = Number(formData.get('endHour'))
    const court = courts.find((item) => item.id === courtIdValue)

    if (
      !category ||
      !skillLevel ||
      !title ||
      !court ||
      !Number.isInteger(capacity) ||
      capacity < 1 ||
      !Number.isInteger(price) ||
      price < 0 ||
      !Number.isInteger(startHour) ||
      startHour < 0 ||
      startHour > 23 ||
      !Number.isInteger(endHour) ||
      endHour < 1 ||
      endHour > 24
    ) {
      setStaffSessionError('Complete the session details with valid capacity, price, court, and times.')
      return
    }

    if (endHour <= startHour) {
      setStaffSessionError('The end time must be later than the start time.')
      return
    }

    const apiCategory = { 'Open play': 'open_play', Clinic: 'clinic', Private: 'private' } as const
    try {
      const created = await api.staffCreateSession({
        date: staffDate,
        court_id: court.id,
        start_hour: startHour,
        end_hour: endHour,
        category: apiCategory[category],
        title,
        skill_level: skillLevel,
        capacity,
        price: price.toFixed(2),
        coach: String(formData.get('coach') ?? '').trim(),
      })
      setStaffSessions((current) => [...current, staffSessionFromApi(created)])
      setShowAddSessionForm(false)
      setStaffSessionError('')
      setStaffSessionsReload((count) => count + 1)
    } catch (error) {
      setStaffSessionError(errorMessage(error))
    }
  }

  function jumpToStaffHour(hourValue: string) {
    setStaffJumpHour(hourValue)
    window.requestAnimationFrame(() => {
      document.getElementById(`staff-time-${hourValue}`)?.scrollIntoView({
        block: 'start',
        behavior: 'smooth',
      })
    })
  }

  const sessionLookupContent = sessionLookupResult ? (
    <div className="lookup-result" aria-live="polite">
      <div className="result-heading">
        <div>
          <p className="eyebrow">SESSION REFERENCE</p>
          <h2>{sessionLookupResult.reference}</h2>
        </div>
        <span className={`request-status status-${sessionLookupResult.status === 'waitlisted' || sessionLookupResult.status === 'requested' ? 'pending' : ['released', 'declined', 'cancelled'].includes(sessionLookupResult.status) ? 'declined' : 'confirmed'}`}>
          {sessionLookupResult.status.replace('_', ' ').toUpperCase()}
        </span>
      </div>
      <p className="lookup-date">{formatDate(sessionLookupResult.date)}</p>
      <div className="lookup-court">
        <strong>{sessionLookupResult.session_title}</strong>
        <span>
          {sessionLookupResult.court_name} · {formatHour(sessionLookupResult.start_hour)} –{' '}
          {formatHour(sessionLookupResult.end_hour)}
        </span>
      </div>
      <div className="lookup-footer">
        <span>
          {sessionLookupResult.status === 'waitlisted' && sessionLookupResult.waitlist_position
            ? `Waitlist position ${sessionLookupResult.waitlist_position}`
            : sessionLookupResult.player_name}
        </span>
        <strong>{formatMoney(Number(sessionLookupResult.price))}</strong>
      </div>
    </div>
  ) : null

  const lookupResultContent = sessionLookupResult ? sessionLookupContent : lookupResult === undefined ? null : lookupResult ? (
    <div className="lookup-result" aria-live="polite">
      <div className="result-heading">
        <div>
          <p className="eyebrow">BOOKING REFERENCE</p>
          <h2>{lookupResult.reference}</h2>
        </div>
        <span className={`request-status status-${lookupResult.status.toLowerCase()}`}>
          {lookupResult.status.toUpperCase()}
        </span>
      </div>
      <p className="lookup-date">{formatDate(lookupResult.date)}</p>
      {Array.from(new Set(lookupResult.slots.map((slot) => slot.courtId))).map((slotCourtId) => (
        <div className="lookup-court" key={slotCourtId}>
          <strong>{courts.find((court) => court.id === slotCourtId)?.name ?? `Court ${slotCourtId}`}</strong>
          <span>
            {lookupResult.slots
              .filter((slot) => slot.courtId === slotCourtId)
              .sort((a, b) => a.hour - b.hour)
              .map((slot) => formatHour(slot.hour))
              .join(', ')}
          </span>
        </div>
      ))}
      <div className="lookup-footer">
        <span>
          {lookupResult.slots.length} court-hour{lookupResult.slots.length === 1 ? '' : 's'}
        </span>
        <strong>{formatMoney(lookupResult.total)}</strong>
      </div>
    </div>
  ) : (
    <p className="lookup-error" role="status">
      No booking found for that reference and mobile number. Check both and try again.
    </p>
  )

  const statusLookupPanel = (
    <section className="status-lookup-panel" id="status-lookup-panel" aria-label="Check booking status">
      <form className="inline-status-form" onSubmit={checkRequest}>
        <label className="inline-status-field" htmlFor="lookup-reference">
          <span>BOOKING REFERENCE</span>
          <input
            id="lookup-reference"
            required
            placeholder="e.g. MPC-1234567"
            value={lookupReference}
            onChange={(event) => setLookupReference(event.target.value)}
          />
        </label>
        <label className="inline-status-field" htmlFor="lookup-mobile">
          <span>MOBILE NUMBER</span>
          <input
            id="lookup-mobile"
            type="tel"
            required
            placeholder="09XXXXXXXXX"
            value={lookupMobile}
            onChange={(event) => setLookupMobile(event.target.value)}
          />
        </label>
        <button className="button button-primary inline-status-button" type="submit">Check status</button>
      </form>
      {lookupError && <p className="lookup-error" role="alert">{lookupError}</p>}
      {lookupResultContent}
    </section>
  )

  const sessionsInDate = sessionCards.filter((session) => session.date === sessionDate)
  const sessionsStatusMessage =
    sessionsState === 'loading' ? (
      <p className="session-status" role="status">Loading sessions…</p>
    ) : sessionsState === 'error' ? (
      <p className="session-status session-form-error" role="alert">
        Could not load sessions. Check that the booking server is running, then try again.
      </p>
    ) : sessionsInDate.length === 0 ? (
      <p className="session-status" role="status">No sessions are scheduled for this date. Try another day.</p>
    ) : null

  function sessionSpots(session: SessionCard) {
    return session.spotsRemaining
  }

  function sessionActionLabel(session: SessionCard) {
    if (sessionSpots(session) > 0) return session.action === 'Request lesson' ? 'Request lesson' : 'Request a spot'
    return 'Join waitlist'
  }

  function openSessionForm(session: SessionCard) {
    setSessionOpenId((current) => (current === session.id ? null : session.id))
    setSessionName('')
    setSessionMobile('')
    setSessionFormError('')
  }

  async function submitSessionRegistration(session: SessionCard, event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = sessionName.trim()
    const mobile = sessionMobile.replace(/[\s-]/g, '')
    if (!name) {
      setSessionFormError('Enter your name.')
      return
    }
    if (!/^(09\d{9}|639\d{9})$/.test(mobile)) {
      setSessionFormError('Enter a valid mobile number, e.g. 09XXXXXXXXX.')
      return
    }
    setSessionBusy(true)
    try {
      const registration = await api.registerSession(Number(session.id), { player_name: name, mobile })
      const waitlisted = registration.status === 'waitlisted'
      setSessionResults((current) => ({
        ...current,
        [session.id]: waitlisted
          ? {
              reference: registration.reference,
              status: 'Waitlisted',
              message: `Session full. You joined the waitlist at position ${registration.waitlist_position ?? 1}.`,
            }
          : {
              reference: registration.reference,
              status: 'Pending',
              message: 'Request received. The venue will confirm your spot.',
            },
      }))
      setSessionFormError('')
      setSessionName('')
      setSessionMobile('')
      setSessionsReload((count) => count + 1)
    } catch (error) {
      setSessionFormError(errorMessage(error))
      setSessionsReload((count) => count + 1)
    } finally {
      setSessionBusy(false)
    }
  }

  function renderSessionRegistration(session: SessionCard, group: string) {
    const isOpen = sessionOpenId === session.id
    const isWaitlist = sessionSpots(session) === 0
    const result = sessionResults[session.id]
    const label = sessionActionLabel(session)
    return (
      <>
        <button
          className="session-action"
          type="button"
          aria-expanded={isOpen}
          onClick={() => openSessionForm(session)}
        >
          {label}
        </button>
        {isOpen && (
          <form className="session-form" onSubmit={(event) => void submitSessionRegistration(session, event)}>
            <div className="session-form-summary">
              <small>{session.level} · {session.court}</small>
              <strong>{session.title}</strong>
              <small>
                {formatRateDate(session.date)} · {session.time} · {formatMoney(session.price)} per {group}
              </small>
            </div>
            <input
              aria-label="Player name"
              placeholder="Player name"
              autoComplete="name"
              value={sessionName}
              onChange={(event) => setSessionName(event.target.value)}
            />
            <input
              aria-label="Mobile number"
              placeholder="09XXXXXXXXX"
              type="tel"
              autoComplete="tel"
              value={sessionMobile}
              onChange={(event) => setSessionMobile(event.target.value)}
            />
            {sessionFormError && <p className="session-form-error" role="alert">{sessionFormError}</p>}
            <button className="session-submit" type="submit" disabled={sessionBusy}>
              {sessionBusy ? 'Sending…' : isWaitlist ? 'Join waitlist' : `Request spot · ${formatMoney(session.price)}`}
            </button>
          </form>
        )}
        {result && (
          <div className="session-result" role="status">
            <strong>{result.reference}</strong>
            <span>{result.message}</span>
            <em>{result.status === 'Pending' ? 'PENDING CONFIRMATION' : 'WAITLISTED'}</em>
          </div>
        )}
      </>
    )
  }

  return (
    <div className="app-shell">
      <header className={perspective === 'player' ? 'site-header player-header' : 'site-header'}>
        <button className="brand" type="button" onClick={() => changePerspective('player')}>
          <span className="brand-mark" aria-hidden="true">{venueProfile.initials}</span>
          <span className="brand-copy">
            <strong>{venueProfile.name}</strong>
            <small>{venueProfile.location}</small>
          </span>
        </button>
        <div className="header-actions">
          <span className="demo-view-label">DEMO VIEW</span>
          <div className="view-switch" role="group" aria-label="Switch demo perspective">
            <button
              type="button"
              aria-pressed={perspective === 'player'}
              className={perspective === 'player' ? 'view-switch-active' : ''}
              onClick={() => changePerspective('player')}
            >
              Player
            </button>
            <button
              type="button"
              aria-pressed={perspective === 'staff'}
              className={perspective === 'staff' ? 'view-switch-active' : ''}
              onClick={() => changePerspective('staff')}
            >
              Staff
            </button>
          </div>
        </div>
      </header>

      <main className={perspective === 'player' ? 'player-main' : 'staff-main'}>
        {dataError && (
          <p className="lookup-error data-error" role="alert">
            {dataError} Availability and prices may be out of date.
          </p>
        )}
        {perspective === 'player' && (
          <>
            <section className="intro">
              <div className="hero-content">
                <p className="eyebrow">RESERVE YOUR COURT</p>
                <h1>Book a court or join Open Play</h1>
                <p className="intro-copy">
                  Choose your date and time for private play, or book a spot in a group session at your skill level.
                </p>
                <p className="hero-note">{venueProfile.description} · {venueProfile.bookingLink}</p>
              </div>
            </section>
            <div className="player-tabs">
              <nav className="main-nav" aria-label="Player navigation">
                <button
                  type="button"
                  className={page === 'booking' ? 'nav-link active' : 'nav-link'}
                  onClick={() => changePage('booking')}
                >
                  Book a court
                </button>
                {venueProfile.showOpenPlay && (
                  <button
                    type="button"
                    className={page === 'open-play' ? 'nav-link active' : 'nav-link'}
                    onClick={() => changePage('open-play')}
                  >
                    Open Play
                  </button>
                )}
                {venueProfile.showCoaching && (
                  <button
                    type="button"
                    className={page === 'coaching' ? 'nav-link active' : 'nav-link'}
                    onClick={() => changePage('coaching')}
                  >
                    Coaching
                  </button>
                )}
              </nav>
              <button
                className="header-request-link"
                type="button"
                aria-expanded={showStatusLookup}
                aria-controls={showStatusLookup ? 'status-lookup-panel' : undefined}
                onClick={() => {
                  setLookupError('')
                  setLookupResult(lastSubmitted ?? undefined)
                  setShowStatusLookup((isOpen) => !isOpen)
                }}
              >
                Check booking status
              </button>
            </div>
          </>
        )}

        {showStatusLookup && (page === 'open-play' || page === 'coaching') && statusLookupPanel}

        {page === 'staff' && !staffUser && staffSessionChecked && (
          <section className="staff-page staff-login-page">
            <form
              className="staff-login-card"
              onSubmit={async (event) => {
                event.preventDefault()
                const form = new FormData(event.currentTarget)
                setStaffLoggingIn(true)
                setStaffLoginError('')
                try {
                  const session = await api.staffLogin(
                    String(form.get('username') ?? '').trim(),
                    String(form.get('password') ?? ''),
                  )
                  setStaffUser(session.username)
                } catch (error) {
                  setStaffLoginError(
                    error instanceof ApiError && error.status === 401
                      ? 'Invalid staff username or password.'
                      : errorMessage(error),
                  )
                } finally {
                  setStaffLoggingIn(false)
                }
              }}
            >
              <p className="eyebrow">STAFF SIGN-IN</p>
              <h1>Club operations</h1>
              <p>Sign in with your staff account to manage bookings and court availability.</p>
              <label htmlFor="staff-username">Username</label>
              <input id="staff-username" name="username" autoComplete="username" required />
              <label htmlFor="staff-password">Password</label>
              <input
                id="staff-password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
              {staffLoginError && <p className="lookup-error" role="alert">{staffLoginError}</p>}
              <button className="button button-primary" type="submit" disabled={staffLoggingIn}>
                {staffLoggingIn ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
          </section>
        )}

        {page === 'staff' && staffUser && (
          <section className="staff-page">
            <div className="staff-banner">
              <div className="staff-banner-content">
                <div>
                  <p className="eyebrow">STAFF WORKSPACE</p>
                  <h1>Club operations</h1>
                  <p>Manage bookings, court availability, and daily performance.</p>
                </div>
                <div className="staff-toolbar-actions">
                  <button
                    type="button"
                    className="staff-action-secondary"
                    onClick={async () => {
                      await api.staffLogout().catch(() => undefined)
                      setStaffUser(null)
                      setRequests([])
                      setStaffBlocks([])
                      closeStaffRequestDrawer()
                    }}
                  >
                    Sign out ({staffUser})
                  </button>
                  <button type="button" className="staff-action-secondary" onClick={() => openStaffDialog('block')}>
                    Block time
                  </button>
                  <button type="button" className="staff-action-primary" onClick={() => openStaffDialog('booking')}>
                    <span aria-hidden="true">+</span> Add booking
                  </button>
                </div>
              </div>
            </div>

            <div className="staff-content">
              {staffActionError && staffDialog === null && (
                <p className="staff-form-error" role="alert">{staffActionError}</p>
              )}              <nav className="staff-tabs" role="tablist" aria-label="Staff workspace">
                {(['Calendar', 'Sessions', 'Court settings', 'Reports'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={staffTab === tab}
                    className={staffTab === tab ? 'staff-tab-active' : ''}
                    onClick={() => setStaffTab(tab)}
                  >
                    {tab}
                  </button>
                ))}
              </nav>

              {staffTab === 'Calendar' && (
                <>
                  <section className="staff-calendar-toolbar" aria-label="Calendar controls">
                    <div className="staff-date-heading">
                      <h2>{formatDate(staffDate)}</h2>
                      <p>Selected date · Cebu local time (UTC+8)</p>
                    </div>
                    <div className="staff-calendar-controls">
                      <div className="staff-mode-switch" role="group" aria-label="Calendar layout">
                        {(['Agenda', 'Grid'] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            aria-pressed={staffCalendarMode === mode}
                            className={staffCalendarMode === mode ? 'staff-mode-active' : ''}
                            onClick={() => {
                              setStaffCalendarMode(mode)
                              if (mode === 'Grid') jumpToStaffHour('13')
                            }}
                          >
                            {mode}
                          </button>
                        ))}
                      </div>
                      <label className="staff-jump-control">
                        <span>Jump to</span>
                        <select value={staffJumpHour} onChange={(event) => jumpToStaffHour(event.target.value)}>
                          {Array.from({ length: 24 }, (_, hour) => (
                            <option key={hour} value={hour}>{formatClockTime(hour)}</option>
                          ))}
                        </select>
                      </label>
                      <label className="staff-date-control" aria-label="Schedule date">
                        <span aria-hidden="true">▣</span>
                        <input
                          type="date"
                          value={staffDate}
                          required
                          onChange={(event) => {
                            if (event.target.value) setStaffDate(event.target.value)
                          }}
                        />
                      </label>
                    </div>
                  </section>

                  <div className="staff-pending-banner">
                    <span className="staff-pending-count">{staffPendingCount}</span>
                    <strong>{staffPendingCount === 1 ? 'Pending request' : 'Pending requests'}</strong>
                    <button
                      type="button"
                      aria-expanded={showStaffPendingRequests}
                      aria-label={showStaffPendingRequests ? 'Hide pending requests' : 'View pending requests'}
                      onClick={() => setShowStaffPendingRequests((current) => !current)}
                    >
                      View requests
                    </button>
                  </div>

                  {showStaffPendingRequests && (
                    <div className="staff-pending-requests" aria-label="Pending booking requests">
                      {demoPendingStatus === 'Pending' && (
                        <article className="staff-pending-request">
                          <div className="staff-pending-request-person">
                            <small>MPC-1002</small>
                            <strong>Mia Santos</strong>
                            <small>1 court-hour · {formatMoney(demoPendingRequest.total)}</small>
                          </div>
                          <div className="staff-pending-request-slots">
                            <span>Court 2 · {formatHour(9)}</span>
                          </div>
                          <button
                            type="button"
                            className="staff-pending-open-request"
                            onClick={() => openStaffRequestDrawer({ kind: 'demo' })}
                          >
                            Open request
                          </button>
                        </article>
                      )}
                      {staffPendingRequests.map((request) => (
                        <article className="staff-pending-request" key={request.reference}>
                          <div className="staff-pending-request-person">
                            <small>{request.reference}</small>
                            <strong>{request.playerName}</strong>
                            <small>
                              {request.slots.length} court-hour{request.slots.length === 1 ? '' : 's'} ·{' '}
                              {formatMoney(request.total)}
                            </small>
                          </div>
                          <div className="staff-pending-request-slots">
                            {request.slots.map((slot) => (
                              <span key={`${slot.courtId}-${slot.hour}`}>
                                {courts.find((court) => court.id === slot.courtId)?.name ?? 'Court'} ·{' '}
                                {formatHour(slot.hour)}
                              </span>
                            ))}
                          </div>
                          <button
                            type="button"
                            className="staff-pending-open-request"
                            onClick={() =>
                              openStaffRequestDrawer({ kind: 'saved', reference: request.reference })
                            }
                          >
                            Open request
                          </button>
                        </article>
                      ))}
                      {staffPendingCount === 0 && (
                        <p className="staff-pending-empty">No pending requests for this date.</p>
                      )}
                    </div>
                  )}

                  {staffCalendarMode === 'Agenda' ? (
                    <section className="staff-agenda" aria-label="Daily agenda">
                      {Array.from(new Set(staffCalendarEvents.map((item) => item.hour)))
                        .sort((left, right) => left - right)
                        .map((hour) => (
                          <div className="staff-agenda-hour" id={`staff-time-${hour}`} key={hour}>
                            <time>{formatClockTime(hour)}</time>
                            <div className="staff-agenda-events">
                              {staffCalendarEvents.filter((item) => item.hour === hour).map((item) => (
                                <article
                                  className={`staff-agenda-event agenda-${item.kind} ${item.status ? `agenda-${item.status.toLowerCase()}` : ''} ${item.kind === 'booking' ? 'agenda-clickable' : ''}`}
                                  key={item.id}
                                  {...(item.kind === 'booking'
                                    ? {
                                        role: 'button',
                                        tabIndex: 0,
                                        'aria-label': `Open ${item.status?.toLowerCase()} booking ${item.title}, ${item.detail}`,
                                        onClick: () => openStaffRequestDrawer({ kind: 'saved', reference: item.title }),
                                        onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
                                          if (event.key === 'Enter' || event.key === ' ') {
                                            event.preventDefault()
                                            openStaffRequestDrawer({ kind: 'saved', reference: item.title })
                                          }
                                        },
                                      }
                                    : {})}
                                >
                                  <span className="agenda-court">
                                    {courts.find((court) => court.id === item.courtId)?.name}
                                  </span>
                                  <span className="agenda-description">
                                    <strong>{item.title}</strong>
                                    <small>{item.detail}</small>
                                  </span>
                                  <time>{formatHour(hour)}</time>
                                </article>
                              ))}
                            </div>
                          </div>
                        ))}
                    </section>
                  ) : (
                    <section className="staff-grid-scroll" aria-label="Court availability grid">
                      <div className="staff-calendar-grid">
                        <div className="staff-grid-header">
                          <span>TIME</span>
                          {courts.map((court) => <strong key={court.id}>{court.name}</strong>)}
                        </div>
                        {Array.from({ length: 24 }, (_, index) => index).map((hour) => (
                          <div className="staff-grid-row" id={`staff-time-${hour}`} key={hour}>
                            <time>{formatClockTime(hour)}</time>
                            {courts.map((court) => {
                              const events = staffCalendarEvents.filter(
                                (item) => item.hour === hour && item.courtId === court.id,
                              )
                              return (
                                <div className="staff-grid-cell" key={court.id}>
                                  {events.length > 0 ? events.map((item) => (
                                    <article
                                      className={`staff-grid-event grid-${item.kind} ${item.status ? `grid-${item.status.toLowerCase()}` : ''} ${item.kind === 'booking' ? 'grid-clickable' : ''}`}
                                      key={item.id}
                                      {...(item.kind === 'booking'
                                        ? {
                                            role: 'button',
                                            tabIndex: 0,
                                            'aria-label': `Open ${item.status?.toLowerCase()} booking ${item.title}, ${item.detail}`,
                                            onClick: () => openStaffRequestDrawer({ kind: 'saved', reference: item.title }),
                                            onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
                                              if (event.key === 'Enter' || event.key === ' ') {
                                                event.preventDefault()
                                                openStaffRequestDrawer({ kind: 'saved', reference: item.title })
                                              }
                                            },
                                          }
                                        : {})}
                                    >
                                      <div>
                                        <span>{item.kind === 'session' ? 'SESSION' : item.kind === 'block' ? 'BLOCKED' : item.status?.toUpperCase()}</span>
                                        <strong>{item.title}</strong>
                                        <small>{item.gridDetail ?? item.detail}</small>
                                      </div>
                                    </article>
                                  )) : (
                                    <button
                                      type="button"
                                      className="staff-grid-available"
                                      onClick={() => openStaffDialog('booking', { courtId: court.id, hour })}
                                    >
                                      Available
                                    </button>
                                  )}
                                </div>
                              )
                            })}
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )}

              {staffTab === 'Sessions' && (
                <div className="staff-sessions-view">
                  <section className="staff-sessions-date">
                    <div>
                      <h2>{formatDate(staffDate)}</h2>
                      <p>Selected date · Cebu local time (UTC+8)</p>
                    </div>
                    <label aria-label="Sessions date">
                      <span aria-hidden="true">▣</span>
                      <input
                        type="date"
                        value={staffDate}
                        onChange={(event) => setStaffDate(event.target.value)}
                      />
                    </label>
                  </section>

                  <div className="staff-sessions-heading">
                    <div>
                      <p className="eyebrow">OPEN PLAY AND COACHING</p>
                      <h2>Sessions</h2>
                    </div>
                    <button type="button" className="staff-session-add" onClick={toggleStaffSessionForm}>
                      {showAddSessionForm ? 'Close form' : '+ Add session'}
                    </button>
                  </div>

                  {staffSessionNotice && <p className="staff-session-no-results" role="alert">{staffSessionNotice}</p>}
                  <div className="staff-session-cards">
                    {visibleStaffSessions.map((session) => {
                      const reserved = session.participants.filter(
                        (participant) =>
                          participant.status !== 'Waitlisted' &&
                          participant.status !== 'Declined' &&
                          participant.status !== 'Cancelled',
                      ).length
                      const pending = session.participants.filter(
                        (participant) => participant.status === 'Pending',
                      ).length
                      const confirmed = session.participants.filter(
                        (participant) =>
                          participant.status === 'Confirmed' || participant.status === 'Checked in',
                      ).length
                      const checkedIn = session.participants.filter(
                        (participant) => participant.status === 'Checked in',
                      ).length
                      const waitlisted = session.participants.filter(
                        (participant) => participant.status === 'Waitlisted',
                      ).length

                      return (
                        <article className="staff-session-card" key={session.id}>
                          <header className="staff-session-card-header">
                            <div>
                              <p className="staff-session-category">{session.category}</p>
                              <h3>{session.title}</h3>
                              <p className="staff-session-summary">
                                {courts.find((court) => court.id === session.courtId)?.name} ·{' '}
                                {formatClockTime(session.startHour)}–{formatClockTime(session.endHour)} ·{' '}
                                {reserved}/{session.capacity} reserved · {pending} pending · {confirmed} confirmed · {checkedIn} checked in · {waitlisted} waitlisted
                              </p>
                            </div>
                            <strong>{formatMoney(session.price)}/person</strong>
                          </header>

                          <div className="staff-session-participants">
                            {session.participants.length > 0 ? (
                              session.participants.map((participant) => (
                                <div className="staff-session-participant" key={participant.id}>
                                  <div>
                                    <strong>{participant.name}</strong>
                                    <small>
                                      {participant.reference} · {participant.status.toLowerCase()}
                                      {participant.status === 'Waitlisted' && participant.waitlistPosition
                                        ? ` #${participant.waitlistPosition}`
                                        : ''}
                                    </small>
                                  </div>
                                  <div className="staff-session-participant-actions">
                                    {participant.status === 'Pending' && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => void runStaffRegistrationAction(session.id, participant.id, 'confirm')}
                                        >
                                          Confirm
                                        </button>
                                        <button
                                          type="button"
                                          className="staff-free-spot"
                                          onClick={() => void runStaffRegistrationAction(session.id, participant.id, 'decline')}
                                        >
                                          Decline
                                        </button>
                                      </>
                                    )}
                                    {participant.status === 'Waitlisted' && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => void runStaffRegistrationAction(session.id, participant.id, 'promote')}
                                        >
                                          Promote
                                        </button>
                                        <button
                                          type="button"
                                          className="staff-free-spot"
                                          onClick={() => void runStaffRegistrationAction(session.id, participant.id, 'release')}
                                        >
                                          Remove
                                        </button>
                                      </>
                                    )}
                                    {(participant.status === 'Confirmed' || participant.status === 'Checked in') && (
                                      <>
                                        <button
                                          type="button"
                                          className={participant.status === 'Checked in' ? 'staff-checked-in' : undefined}
                                          aria-pressed={participant.status === 'Checked in'}
                                          onClick={() =>
                                            void runStaffRegistrationAction(
                                              session.id,
                                              participant.id,
                                              participant.status === 'Checked in' ? 'undo_check_in' : 'check_in',
                                            )
                                          }
                                        >
                                          {participant.status === 'Checked in' ? 'Arrived' : 'Check in'}
                                        </button>
                                        <button
                                          type="button"
                                          className="staff-free-spot"
                                          onClick={() => void runStaffRegistrationAction(session.id, participant.id, 'release')}
                                        >
                                          Free spot
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </div>
                              ))
                            ) : (
                              <p className="staff-session-empty">
                                No participants yet. New requests will appear here.
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            className="staff-free-spot"
                            onClick={() => void cancelStaffSession(session.id)}
                          >
                            Cancel session
                          </button>
                        </article>
                      )
                    })}
                    {visibleStaffSessions.length === 0 && (
                      <div className="staff-session-no-results">
                        <strong>No sessions on this date</strong>
                        <span>Use Add session to publish open play or coaching.</span>
                      </div>
                    )}
                  </div>

                  {showAddSessionForm && (
                    <form className="staff-session-form" onSubmit={addStaffSession}>
                      <div className="staff-session-form-fields">
                        <label>
                          <span>Type</span>
                          <select name="category" defaultValue="Open play">
                            <option value="Open play">Open play</option>
                            <option value="Clinic">Clinic</option>
                            <option value="Private">Private lesson</option>
                          </select>
                        </label>
                        <label>
                          <span>Title</span>
                          <input name="title" defaultValue="Evening Open Play" required />
                        </label>
                        <label>
                          <span>Coach (optional)</span>
                          <input name="coach" />
                        </label>
                        <label>
                          <span>Court</span>
                          <select name="courtId" defaultValue="4">
                            {courts.map((court) => <option key={court.id} value={court.id}>{court.name}</option>)}
                          </select>
                        </label>
                        <label>
                          <span>Skill level</span>
                          <select name="skillLevel" defaultValue="Beginner">
                            {(['All levels', 'Beginner', 'Intermediate', 'Advanced'] as const).map((level) => (
                              <option key={level} value={level}>{level}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          <span>Capacity</span>
                          <input
                            type="number"
                            name="capacity"
                            min="1"
                            step="1"
                            value={staffSessionDraft.capacity}
                            onChange={(event) => setStaffSessionDraft((current) => ({
                              ...current,
                              capacity: Number(event.target.value),
                            }))}
                          />
                        </label>
                        <label>
                          <span>Price per person</span>
                          <input type="number" name="price" min="0" step="1" defaultValue="200" />
                        </label>
                        <label>
                          <span>Starts</span>
                          <select
                            name="startHour"
                            value={staffSessionDraft.startHour}
                            onChange={(event) => setStaffSessionDraft((current) => ({
                              ...current,
                              startHour: Number(event.target.value),
                            }))}
                          >
                            {Array.from({ length: 24 }, (_, hour) => (
                              <option key={hour} value={hour}>{formatClockTime(hour)}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          <span>Ends</span>
                          <select
                            name="endHour"
                            value={staffSessionDraft.endHour}
                            onChange={(event) => setStaffSessionDraft((current) => ({
                              ...current,
                              endHour: Number(event.target.value),
                            }))}
                          >
                            {Array.from({ length: 24 }, (_, index) => {
                              const hour = index + 1
                              return <option key={hour} value={hour}>{formatClockTime(hour)}</option>
                            })}
                          </select>
                        </label>
                      </div>

                      <div className="staff-session-form-summary">
                        <span>Slots left: {Math.max(0, staffSessionDraft.capacity)}</span>
                        {staffSessionDraft.endHour > staffSessionDraft.startHour ? (
                          <span>
                            {formatClockTime(staffSessionDraft.startHour)}–{formatClockTime(staffSessionDraft.endHour)} ·{' '}
                            {staffSessionDraft.endHour - staffSessionDraft.startHour} hour
                            {staffSessionDraft.endHour - staffSessionDraft.startHour === 1 ? '' : 's'}
                          </span>
                        ) : (
                          <span>Choose an end time after the start time</span>
                        )}
                      </div>
                      {staffSessionError && <p className="staff-session-error" role="alert">{staffSessionError}</p>}
                      <button type="submit" className="staff-session-submit">Create session</button>
                    </form>
                  )}
                </div>
              )}

              {staffTab === 'Court settings' && (
                <div className="staff-court-settings-view">
                  <section className="staff-sessions-date" aria-label="Court settings date">
                    <div>
                      <h2>{formatDate(staffDate)}</h2>
                      <p>Selected date · Cebu local time (UTC+8)</p>
                    </div>
                    <label>
                      <input
                        aria-label="Schedule date"
                        type="date"
                        value={staffDate}
                        onChange={(event) => setStaffDate(event.target.value)}
                      />
                    </label>
                  </section>
                  <section className="staff-venue-profile">
                    <div className="staff-settings-section-title">
                      <p className="eyebrow">PUBLIC INFORMATION</p>
                      <h2>Venue profile</h2>
                    </div>
                    <form className="staff-venue-form" onSubmit={saveVenueProfileForm}>
                      <div className="staff-venue-fields">
                        <label>
                          <span>Venue name</span>
                          <input
                            value={venueProfileDraft.name}
                            onChange={(event) => {
                              setVenueProfileDraft((current) => ({ ...current, name: event.target.value }))
                              setVenueProfileError('')
                            }}
                            required
                          />
                        </label>
                        <label>
                          <span>Logo initials</span>
                          <input
                            value={venueProfileDraft.initials}
                            maxLength={4}
                            onChange={(event) => {
                              setVenueProfileDraft((current) => ({ ...current, initials: event.target.value }))
                              setVenueProfileError('')
                            }}
                            required
                          />
                        </label>
                        <label>
                          <span>Location</span>
                          <input
                            value={venueProfileDraft.location}
                            onChange={(event) => {
                              setVenueProfileDraft((current) => ({ ...current, location: event.target.value }))
                              setVenueProfileError('')
                            }}
                            required
                          />
                        </label>
                        <label>
                          <span>Contact or booking link</span>
                          <input
                            value={venueProfileDraft.bookingLink}
                            onChange={(event) => {
                              setVenueProfileDraft((current) => ({ ...current, bookingLink: event.target.value }))
                              setVenueProfileError('')
                            }}
                            required
                          />
                        </label>
                      </div>
                      <label className="staff-venue-description">
                        <span>Booking instructions</span>
                        <textarea
                          value={venueProfileDraft.description}
                          onChange={(event) => {
                            setVenueProfileDraft((current) => ({ ...current, description: event.target.value }))
                            setVenueProfileError('')
                          }}
                          required
                        />
                      </label>
                      <div className="staff-venue-form-footer">
                        <div className="staff-venue-visibility">
                          <label>
                            <input
                              type="checkbox"
                              checked={venueProfileDraft.showOpenPlay}
                              onChange={(event) => setVenueProfileDraft((current) => ({
                                ...current,
                                showOpenPlay: event.target.checked,
                              }))}
                            />
                            <span>Show Open Play</span>
                          </label>
                          <label>
                            <input
                              type="checkbox"
                              checked={venueProfileDraft.showCoaching}
                              onChange={(event) => setVenueProfileDraft((current) => ({
                                ...current,
                                showCoaching: event.target.checked,
                              }))}
                            />
                            <span>Show Coaching</span>
                          </label>
                        </div>
                        <button type="submit" className="staff-settings-save-profile">Save venue profile</button>
                      </div>
                      {venueProfileError && <p className="staff-settings-error" role="alert">{venueProfileError}</p>}
                    </form>
                  </section>

                  <section className="staff-settings-section">
                    <div className="staff-settings-section-heading">
                      <div>
                        <p className="eyebrow">AVAILABILITY &amp; PRICING</p>
                        <h2>Court settings</h2>
                      </div>
                      <p>Saved rates apply to new reservations. Existing quotes do not change.</p>
                    </div>
                    <div className="staff-court-settings-grid">
                      {courts.map((court) => (
                        <article className="staff-court-setting-card" key={court.id}>
                          <header>
                            <h3>{court.name}</h3>
                            <span className={`staff-court-status court-status-${court.availabilityMode}`}>
                              {court.availabilityMode === 'open' ? 'OPEN' : court.availabilityMode.toUpperCase()}
                            </span>
                          </header>
                          <div className="staff-court-mode-options" role="group" aria-label={`${court.name} availability`}>
                            {([
                              { mode: 'open', label: 'Open 24 hours' },
                              { mode: 'custom', label: 'Custom hours' },
                              { mode: 'closed', label: 'Closed' },
                            ] as const).map(({ mode, label }) => (
                              <button
                                type="button"
                                key={mode}
                                aria-pressed={court.availabilityMode === mode}
                                className={court.availabilityMode === mode ? 'staff-court-mode-active' : ''}
                                onClick={() => updateCourtAvailability(court.id, mode)}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                          {court.availabilityMode === 'custom' && (
                            <div className="staff-court-custom-hours">
                              <label>
                                <span>Opens</span>
                                <select
                                  value={court.openHour}
                                  onChange={(event) => updateCourtHours(court.id, 'openHour', Number(event.target.value))}
                                >
                                  {Array.from({ length: 24 }, (_, hour) => (
                                    <option key={hour} value={hour}>{formatClockTime(hour)}</option>
                                  ))}
                                </select>
                              </label>
                              <label>
                                <span>Closes</span>
                                <select
                                  value={court.closeHour}
                                  onChange={(event) => updateCourtHours(court.id, 'closeHour', Number(event.target.value))}
                                >
                                  {Array.from({ length: 24 }, (_, index) => {
                                    const hour = index + 1
                                    return <option key={hour} value={hour}>{formatClockTime(hour)}</option>
                                  })}
                                </select>
                              </label>
                            </div>
                          )}
                          <form className="staff-court-rate-form" onSubmit={(event) => saveCourtRates(event, court.id)}>
                            <label>
                              <span>Weekday rate (₱)</span>
                              <input type="number" name="weekdayRate" min="0" step="1" defaultValue={court.weekdayRate} />
                            </label>
                            <label>
                              <span>Weekend rate (₱)</span>
                              <input type="number" name="weekendRate" min="0" step="1" defaultValue={court.weekendRate} />
                            </label>
                            <button type="submit">Save rates</button>
                          </form>
                          {courtSettingsErrors[court.id] && (
                            <p className="staff-settings-error" role="alert">{courtSettingsErrors[court.id]}</p>
                          )}
                        </article>
                      ))}
                    </div>
                  </section>

                  <section className="staff-settings-section">
                    <div className="staff-settings-section-heading">
                      <div>
                        <p className="eyebrow">SHARED INVENTORY</p>
                        <h2>Equipment and extras</h2>
                      </div>
                      <p>Pending and confirmed bookings hold stock.</p>
                    </div>
                    <div className="staff-inventory-grid">
                      {([
                        { id: 'paddles', label: 'Rental paddle', priceLabel: 'Price per booking' },
                        { id: 'ballPacks', label: 'Ball pack', priceLabel: 'Price per pack' },
                        { id: 'trainingKits', label: 'Training kit with cones and targets', priceLabel: 'Price per hour' },
                        { id: 'ballMachines', label: 'Ball machine', priceLabel: 'Price per hour' },
                      ] as const).map(({ id, label, priceLabel }) => (
                        <article className="staff-inventory-card" key={id}>
                          <div className="staff-inventory-title">
                            <strong>{label}</strong>
                            <label className="staff-inventory-available">
                              <input
                                type="checkbox"
                                checked={inventorySettings[id].available}
                                onChange={(event) => updateInventoryAvailability(id, event.target.checked)}
                              />
                              <span>Available to book</span>
                            </label>
                          </div>
                          <div className="staff-inventory-fields">
                            <label>
                              <span>{priceLabel} (₱)</span>
                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={inventoryDrafts[id].rate}
                                onChange={(event) => updateInventoryDraft(id, 'rate', event.target.value)}
                                onBlur={() => saveInventoryField(id, 'rate')}
                              />
                            </label>
                            <label>
                              <span>Stock</span>
                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={inventoryDrafts[id].stock}
                                onChange={(event) => updateInventoryDraft(id, 'stock', event.target.value)}
                                onBlur={() => saveInventoryField(id, 'stock')}
                              />
                            </label>
                          </div>
                          {inventoryErrors[id] && <p className="staff-settings-error" role="alert">{inventoryErrors[id]}</p>}
                        </article>
                      ))}
                    </div>
                  </section>
                </div>
              )}

              {staffTab === 'Reports' && (
                <div className="staff-reports-view">
                  <section className="staff-sessions-date" aria-label="Reports date">
                    <div>
                      <h2>{formatDate(staffDate)}</h2>
                      <p>Selected date · Cebu local time (UTC+8)</p>
                    </div>
                    <label className="staff-report-date-picker">
                      <input
                        aria-label="Report date"
                        type="date"
                        value={staffDate}
                        required
                        onChange={(event) => {
                          if (event.target.value) setStaffDate(event.target.value)
                        }}
                      />
                    </label>
                  </section>

                  <div className="staff-reports-heading">
                    <div>
                      <p className="eyebrow">DAILY SNAPSHOT</p>
                      <h2>Reports</h2>
                    </div>
                    <p>Each active reference is counted once. Values use saved slot prices.</p>
                  </div>

                  <div className="staff-report-metrics">
                    <article>
                      <span>Pending requests</span>
                      <strong>{staffReportBookings.filter((booking) => booking.status === 'Pending').length}</strong>
                      <small>booking references</small>
                    </article>
                    <article>
                      <span>Confirmed bookings</span>
                      <strong>{staffReportConfirmedBookings.length}</strong>
                      <small>booking references</small>
                    </article>
                    <article>
                      <span>Confirmed court-hours</span>
                      <strong>{staffReportConfirmedCourtHours}</strong>
                      <small>confirmed court slots</small>
                    </article>
                    <article className="staff-report-metric-highlight">
                      <span>Quoted value (confirmed)</span>
                      <strong>{formatMoney(staffReportConfirmedValue)}</strong>
                      <small>quoted at booking, not payments</small>
                    </article>
                    <article>
                      <span>Declined</span>
                      <strong>{staffReportBookings.filter((booking) => booking.status === 'Declined').length}</strong>
                      <small>booking references</small>
                    </article>
                    <article>
                      <span>Cancelled</span>
                      <strong>{staffReportBookings.filter((booking) => booking.status === 'Cancelled').length}</strong>
                      <small>booking references</small>
                    </article>
                    <article>
                      <span>Payments received</span>
                      <strong>{formatMoney(staffReportPaymentsReceived)}</strong>
                      <small>recorded by staff</small>
                    </article>
                    <article>
                      <span>Equipment quoted</span>
                      <strong>{formatMoney(staffReportRentalSales)}</strong>
                      <small>quoted equipment value</small>
                    </article>
                    <article>
                      <span>Open-play / clinic attendance</span>
                      <strong>{staffReportCheckedIn}</strong>
                      <small>checked-in participants</small>
                    </article>
                  </div>

                  <section className="staff-report-panel">
                    <div className="staff-report-panel-heading">
                      <h3>Confirmed hours by court</h3>
                      <span>{formatRateDate(staffDate)}</span>
                    </div>
                    <div className="staff-report-court-hours">
                      {staffReportHoursByCourt.map((court) => (
                        <div className="staff-report-court-row" key={court.id}>
                          <strong>{court.name}</strong>
                          <div
                            className="staff-report-court-track"
                            role="progressbar"
                            aria-label={`${court.name} confirmed hours`}
                            aria-valuemin={0}
                            aria-valuemax={staffReportHoursScale}
                            aria-valuenow={court.hours}
                          >
                            <span
                              style={{
                                width: `${Math.min(100, (court.hours / staffReportHoursScale) * 100)}%`,
                              }}
                            />
                          </div>
                          <span>{court.hours} {court.hours === 1 ? 'hour' : 'hours'}</span>
                        </div>
                      ))}
                    </div>
                  </section>

                  <section className="staff-report-panel">
                    <div className="staff-report-panel-heading">
                      <h3>Daily booking records</h3>
                      <span>Includes declined and cancelled</span>
                    </div>
                    <div className="staff-report-booking-records">
                      {staffReportBookings.map((booking) => (
                        <article
                          className="staff-report-booking-record"
                          key={booking.reference}
                          role="button"
                          tabIndex={0}
                          aria-label={`Open booking ${booking.reference}, ${booking.playerName}, ${booking.status}`}
                          onClick={() => openStaffRequestDrawer({ kind: 'saved', reference: booking.reference })}
                          onKeyDown={(event: KeyboardEvent<HTMLElement>) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault()
                              openStaffRequestDrawer({ kind: 'saved', reference: booking.reference })
                            }
                          }}
                        >
                          <div>
                            <strong>{booking.reference}</strong>
                            <span>
                              {booking.playerName} ·{' '}
                              <span className={`staff-report-status report-status-${booking.status.toLowerCase()}`}>
                                {booking.status}
                              </span>
                            </span>
                            <small>
                              {booking.slots.length} court hour{booking.slots.length === 1 ? '' : 's'} ·{' '}
                              {booking.slots.map((slot) => `Court ${slot.courtId}`).join(', ')}
                            </small>
                          </div>
                          <strong>{formatMoney(booking.total)}</strong>
                        </article>
                      ))}
                    </div>
                  </section>
                </div>
              )}

              <p className="staff-demo-note">
                Staff workspace · Bookings, sessions and settings are saved to the server.
              </p>
            </div>

            {staffDialog && (
              <div
                className="staff-dialog-backdrop"
                onMouseDown={(event) => {
                  if (event.target === event.currentTarget) setStaffDialog(null)
                }}
              >
                <section
                  className={`staff-dialog ${staffDialog === 'booking' ? 'staff-booking-dialog' : 'staff-block-dialog'}`}
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="staff-dialog-title"
                >
                  <div className="staff-dialog-heading">
                    <div>
                      <p className="eyebrow">
                        {staffDialog === 'requests'
                          ? 'ACTION NEEDED'
                          : staffDialog === 'booking'
                            ? 'NEW CONFIRMED BOOKING'
                            : 'TEMPORARY CLOSURE'}
                      </p>
                      <h2 id="staff-dialog-title">
                        {staffDialog === 'requests'
                          ? 'Requests & bookings'
                          : staffDialog === 'booking'
                            ? 'Add booking'
                            : 'Block time'}
                      </h2>
                    </div>
                    <button type="button" aria-label="Close dialog" onClick={() => setStaffDialog(null)}>×</button>
                  </div>

                  {staffDialog === 'requests' ? (
                    <div className="staff-dialog-requests">
                      {demoPendingStatus === 'Pending' && (
                        <article className="staff-dialog-request">
                          <div><strong>Mia Santos</strong><small>MPC-1002 · Court 2 · {formatHour(9)}</small></div>
                          <span className="request-status">Pending</span>
                          <div className="staff-request-actions">
                            <button type="button" className="staff-decline-button" onClick={() => setDemoPendingStatus('Declined')}>Decline</button>
                            <button type="button" className="button button-primary staff-confirm-button" onClick={() => setDemoPendingStatus('Confirmed')}>Confirm</button>
                          </div>
                        </article>
                      )}
                      {staffPendingRequests.map((request) => (
                        <article className="staff-dialog-request" key={request.reference}>
                          <div>
                            <strong>{request.playerName}</strong>
                            <small>{request.reference} · {request.mobile}</small>
                            <small>{request.slots.map((slot) => `${courts.find((court) => court.id === slot.courtId)?.name} · ${formatHour(slot.hour)}`).join(', ')}</small>
                          </div>
                          <span className="request-status">Pending</span>
                          <div className="staff-request-actions">
                            <button type="button" className="staff-decline-button" onClick={() => updateRequestStatus(request.reference, 'Declined')}>Decline</button>
                            <button type="button" className="button button-primary staff-confirm-button" onClick={() => updateRequestStatus(request.reference, 'Confirmed')}>Confirm</button>
                          </div>
                        </article>
                      ))}
                      {staffPendingCount === 0 && <p className="staff-dialog-empty">No pending requests for this date.</p>}
                      {staffConfirmedRequests.length > 0 && (
                        <div className="staff-dialog-confirmed">
                          <h3>Confirmed bookings</h3>
                          {staffConfirmedRequests.map((request) => (
                            <article key={request.reference}>
                              <div>
                                <strong>{request.playerName}</strong>
                                <small>{request.reference} · {request.mobile}</small>
                                <small>{request.slots.map((slot) => `${courts.find((court) => court.id === slot.courtId)?.name} · ${formatHour(slot.hour)}`).join(', ')}</small>
                              </div>
                              <strong>{formatMoney(request.total)}</strong>
                              <button type="button" className="staff-decline-button" onClick={() => updateRequestStatus(request.reference, 'Cancelled')}>Cancel booking</button>
                            </article>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <form
                      className="staff-action-form"
                      onSubmit={staffDialog === 'booking' ? addStaffBooking : addStaffBlock}
                    >
                      {staffDialog === 'booking' ? (
                        <>
                          <label>
                            <span>Court</span>
                            <select
                              name="courtId"
                              value={staffBookingCourtId}
                              onChange={(event) => {
                                setStaffBookingCourtId(Number(event.target.value))
                                setStaffBookingHours([])
                              }}
                            >
                              {courts.map((court) => (
                                <option key={court.id} value={court.id}>{court.name}</option>
                              ))}
                            </select>
                          </label>
                          <label>
                            <span>Date</span>
                            <input
                              type="date"
                              name="date"
                              value={staffBookingDate}
                              required
                              onChange={(event) => {
                                if (event.target.value) {
                                  setStaffBookingDate(event.target.value)
                                  setStaffBookingHours([])
                                }
                              }}
                            />
                          </label>
                          <label>
                            <span>Player name</span>
                            <input name="playerName" autoComplete="name" required />
                          </label>
                          <label>
                            <span>Mobile number</span>
                            <input name="mobile" type="tel" autoComplete="tel" required />
                          </label>
                          <label>
                            <span>Source</span>
                            <select name="source" defaultValue="Walk-in">
                              <option>Walk-in</option>
                              <option>Phone</option>
                              <option>Facebook</option>
                              <option>Other</option>
                            </select>
                          </label>
                          <div className="staff-booking-slots">
                            <div className="staff-booking-slots-heading">
                              <span>Time slots</span>
                              <strong>{staffBookingHours.length} selected</strong>
                            </div>
                            <div className="staff-booking-slots-grid" role="group" aria-label="Select booking time slots">
                              {Array.from({ length: 24 }, (_, hour) => {
                                const slotStatus = getStaffSlotStatus(
                                  staffBookingDate,
                                  staffBookingCourtId,
                                  hour,
                                )
                                const isSelected = staffBookingHours.includes(hour)
                                return (
                                  <button
                                    type="button"
                                    key={hour}
                                    className={isSelected
                                      ? 'staff-booking-slot staff-booking-slot-selected'
                                      : `staff-booking-slot staff-booking-slot-${slotStatus}`}
                                    aria-pressed={isSelected}
                                    disabled={slotStatus !== 'available' && !isSelected}
                                    onClick={() => toggleStaffBookingHour(hour)}
                                  >
                                    {formatClockTime(hour)}
                                  </button>
                                )
                              })}
                            </div>
                          </div>
                        </>
                      ) : (
                        <>
                          <label>
                            <span>Court</span>
                            <select name="courtId" defaultValue="4">
                              {courts.map((court) => (
                                <option key={court.id} value={court.id}>{court.name}</option>
                              ))}
                            </select>
                          </label>
                          <label>
                            <span>Date</span>
                            <input type="date" name="date" defaultValue={staffDate} required />
                          </label>
                          <label>
                            <span>Starts</span>
                            <select
                              name="startHour"
                              value={staffBlockStartHour}
                              onChange={(event) => {
                                const hour = Number(event.target.value)
                                setStaffBlockStartHour(hour)
                                if (hour >= staffBlockEndHour) setStaffBlockEndHour(hour + 1)
                              }}
                            >
                              {Array.from({ length: 24 }, (_, hour) => (
                                <option key={hour} value={hour}>{formatClockTime(hour)}</option>
                              ))}
                            </select>
                          </label>
                          <label>
                            <span>Ends</span>
                            <select
                              name="endHour"
                              value={staffBlockEndHour}
                              onChange={(event) => setStaffBlockEndHour(Number(event.target.value))}
                            >
                              {Array.from(
                                { length: 24 - staffBlockStartHour },
                                (_, index) => {
                                  const hour = staffBlockStartHour + index + 1
                                  return <option key={hour} value={hour}>{formatClockTime(hour)}</option>
                                },
                              )}
                            </select>
                          </label>
                          <label>
                            <span>Reason</span>
                            <select name="reason" defaultValue="Maintenance">
                              <option>Maintenance</option>
                              <option>Private event</option>
                              <option>Weather</option>
                              <option>Other</option>
                            </select>
                          </label>
                        </>
                      )}
                      {staffActionError && <p className="staff-form-error" role="alert">{staffActionError}</p>}
                      <div className="staff-dialog-footer">
                        <button type="submit" className="staff-action-primary">
                          {staffDialog === 'booking'
                            ? 'Save confirmed booking'
                            : `Block ${staffBlockEndHour - staffBlockStartHour} hour${staffBlockEndHour - staffBlockStartHour === 1 ? '' : 's'}`}
                        </button>
                      </div>
                    </form>
                  )}
                  {staffDialog === 'block' && staffBlocks.filter((block) => block.date === staffDate).length > 0 && (
                    <div className="staff-dialog-confirmed">
                      <h3>Blocked on {formatRateDate(staffDate)}</h3>
                      {staffBlocks
                        .filter((block) => block.date === staffDate)
                        .sort((a, b) => a.courtId - b.courtId || a.hour - b.hour)
                        .map((block) => (
                          <article className="staff-dialog-request" key={block.id}>
                            <div>
                              <strong>{courts.find((court) => court.id === block.courtId)?.name ?? `Court ${block.courtId}`}</strong>
                              <small>{formatHour(block.hour)} · {block.reason}</small>
                            </div>
                            <button type="button" className="staff-decline-button" onClick={() => removeStaffBlock(block.id)}>
                              Remove
                            </button>
                          </article>
                        ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {staffRequestDrawer && selectedStaffRequest && (
              <div
                className="staff-request-drawer-backdrop"
                onMouseDown={(event) => {
                  if (event.target === event.currentTarget) closeStaffRequestDrawer()
                }}
              >
                <aside
                  className="staff-request-drawer"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="staff-request-drawer-title"
                >
                  <div className="staff-request-drawer-top">
                    <span className={selectedStaffRequest.status === 'Confirmed' ? 'is-confirmed' : ''}>
                      {selectedStaffRequest.status === 'Confirmed'
                        ? 'Confirmed booking'
                        : selectedStaffRequest.status === 'Pending'
                          ? 'Pending request'
                          : `${selectedStaffRequest.status} booking`}
                    </span>
                    <button
                      type="button"
                      aria-label="Close request"
                      onClick={closeStaffRequestDrawer}
                    >
                      ×
                    </button>
                  </div>
                  <header className="staff-request-drawer-header">
                    <h2 id="staff-request-drawer-title">{selectedStaffRequest.playerName}</h2>
                    <p>
                      {selectedStaffRequest.reference} · {selectedStaffRequest.mobile || 'Mobile not provided'} ·{' '}
                      {selectedStaffRequest.source ?? 'Online'}
                    </p>
                    <time>{formatDate(selectedStaffRequest.date)}</time>
                  </header>

                  {rescheduleOpen ? (
                    <section className="staff-reschedule" aria-label="Reschedule booking">
                      {rescheduleError && <p className="staff-request-notice" role="alert">{rescheduleError}</p>}
                      <div className="staff-reschedule-fields">
                        <label>
                          <span>New date</span>
                          <input
                            type="date"
                            min={today}
                            value={rescheduleDate}
                            onChange={(event) => changeRescheduleDate(event.target.value)}
                          />
                        </label>
                        <label>
                          <span>Choose court</span>
                          <select
                            value={rescheduleCourtId}
                            onChange={(event) => setRescheduleCourtId(Number(event.target.value))}
                          >
                            {courts.map((court) => (
                              <option key={court.id} value={court.id}>{court.name}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <div className="staff-reschedule-slots" role="group" aria-label="Select new court times">
                        {Array.from({ length: 24 }, (_, hour) => {
                          const apiSlot = rescheduleCourts
                            .find((court) => court.id === rescheduleCourtId)
                            ?.slots.find((slot) => slot.hour === hour)
                          const isSelected = rescheduleSlots.some(
                            (slot) => slot.courtId === rescheduleCourtId && slot.hour === hour,
                          )
                          const isOwn =
                            rescheduleDate === selectedStaffRequest.date &&
                            selectedStaffRequest.slots.some(
                              (slot) => slot.courtId === rescheduleCourtId && slot.hour === hour,
                            )
                          const open = apiSlot?.status === 'available' || isOwn
                          return (
                            <button
                              type="button"
                              key={hour}
                              className={isSelected ? 'is-selected' : open ? '' : 'is-unavailable'}
                              aria-pressed={isSelected}
                              onClick={() => toggleRescheduleSlot(rescheduleCourtId, hour, open)}
                            >
                              {formatClockTime(hour)}
                            </button>
                          )
                        })}
                      </div>
                      {rescheduleSlots.length > 0 && (
                        <div className="staff-reschedule-chosen">
                          {[...rescheduleSlots]
                            .sort((a, b) => a.courtId - b.courtId || a.hour - b.hour)
                            .map((slot) => {
                              const rate = Number(
                                rescheduleCourts.find((court) => court.id === slot.courtId)?.rate ?? 0,
                              )
                              return (
                                <div className="staff-request-court-slot" key={`${slot.courtId}-${slot.hour}`}>
                                  <span>
                                    {courts.find((court) => court.id === slot.courtId)?.name ?? 'Court'} ·{' '}
                                    {formatHour(slot.hour)}
                                  </span>
                                  <strong>{formatMoney(rate)}</strong>
                                  <button
                                    type="button"
                                    aria-label={`Remove ${formatHour(slot.hour)}`}
                                    onClick={() => toggleRescheduleSlot(slot.courtId, slot.hour)}
                                  >
                                    ×
                                  </button>
                                </div>
                              )
                            })}
                        </div>
                      )}
                      {(() => {
                        const newCourtTotal = rescheduleSlots.reduce(
                          (sum, slot) =>
                            sum + Number(rescheduleCourts.find((court) => court.id === slot.courtId)?.rate ?? 0),
                          0,
                        )
                        const difference = newCourtTotal - selectedStaffRequestCourtTotal
                        return (
                          <div className="staff-reschedule-summary">
                            <div>
                              <small>Revised total</small>
                              <strong>{formatMoney(selectedStaffRequest.total + difference)}</strong>
                            </div>
                            <div>
                              <small>Price difference</small>
                              <strong>
                                {difference < 0 ? '-' : ''}
                                {formatMoney(Math.abs(difference))}
                              </strong>
                            </div>
                          </div>
                        )
                      })()}
                      <div className="staff-request-decision-actions">
                        <button type="button" disabled={rescheduleBusy} onClick={() => void saveReschedule()}>
                          {rescheduleBusy ? 'Saving…' : 'Save reschedule'}
                        </button>
                        <button type="button" onClick={closeReschedule}>Keep original</button>
                      </div>
                    </section>
                  ) : (
                  <>
                  <section className="staff-request-court-list" aria-label="Requested court times">
                    {selectedStaffRequestCourtGroups.map((group) => (
                      <article className="staff-request-court" key={group.courtId}>
                        <div className="staff-request-court-heading">
                          <strong>{courts.find((court) => court.id === group.courtId)?.name ?? 'Court'}</strong>
                          <small>
                            {group.slots.length} hour{group.slots.length === 1 ? '' : 's'}
                          </small>
                        </div>
                        {group.slots.map((slot) => (
                          <div className="staff-request-court-slot" key={`${slot.courtId}-${slot.hour}`}>
                            <span>{formatHour(slot.hour)}</span>
                            <strong>{formatMoney(slot.rate)}</strong>
                          </div>
                        ))}
                        <div className="staff-request-court-subtotal">
                          <span>{courts.find((court) => court.id === group.courtId)?.name ?? 'Court'} subtotal</span>
                          <strong>{formatMoney(group.subtotal)}</strong>
                        </div>
                      </article>
                    ))}
                  </section>

                  {selectedStaffRequestEquipment.some((item) => item.count > 0) && (
                    <section className="staff-request-reserved" aria-label="Reserved equipment and extras">
                      <h3>Equipment and extras</h3>
                      {selectedStaffRequestEquipment
                        .filter((item) => item.count > 0)
                        .map((item) => {
                          const handoffStatus = selectedStaffRequest.equipmentHandoff?.[item.id]
                          const assignedSlots =
                            item.id === 'trainingKits'
                              ? selectedStaffRequest.extras?.trainingKitSlots ?? []
                              : item.id === 'ballMachines'
                                ? selectedStaffRequest.extras?.ballMachineSlots ?? []
                                : []
                          return (
                            <div className="staff-request-handoff-row" key={item.id}>
                              <div>
                                <strong>{item.count}× {item.label}</strong>
                                <small>
                                  {item.id === 'trainingKits' || item.id === 'ballMachines'
                                    ? `${item.count} assigned court-hour${item.count === 1 ? '' : 's'}`
                                    : formatMoney(item.rate)}
                                  {item.id === 'trainingKits' || item.id === 'ballMachines'
                                    ? ` · ${formatMoney(item.rate * item.count)}`
                                    : ''}
                                  {' · '}
                                  {handoffStatus?.toLowerCase() ?? 'reserved'}
                                </small>
                                {assignedSlots.map((slot) => (
                                  <small key={`${slot.courtId}-${slot.hour}`}>
                                    {courts.find((court) => court.id === slot.courtId)?.name ?? 'Court'} ·{' '}
                                    {formatHour(slot.hour)}
                                  </small>
                                ))}
                              </div>
                              {handoffStatus === 'Returned' ? (
                                <span className="staff-request-returned">Returned</span>
                              ) : (
                                <button
                                  type="button"
                                  className="staff-request-handoff-button"
                                  onClick={() => markStaffRequestEquipment(item.id)}
                                >
                                  {handoffStatus === 'Issued'
                                    ? 'Mark returned'
                                    : item.id === 'ballPacks'
                                      ? 'Mark collected'
                                      : 'Mark issued'}
                                </button>
                              )}
                            </div>
                          )
                        })}
                    </section>
                  )}

                  <section className="staff-request-equipment" aria-label="Add equipment to this reference">
                    <h3>Add equipment to this reference</h3>
                    {selectedStaffRequestEquipment.map((item) => {
                      const maxQuantity =
                        item.id === 'trainingKits' || item.id === 'ballMachines'
                          ? Math.min(item.stock, selectedStaffRequest.slots.length)
                          : item.stock
                      const availableCount = Math.max(0, maxQuantity - item.count)
                      return (
                        <div className="staff-request-equipment-row" key={item.id}>
                          <div>
                            <strong>{item.label}</strong>
                            <small>
                              {formatMoney(item.rate)}
                              {item.unit === 'booking' ? '' : `/${item.unit}`} ·{' '}
                              {item.available ? `${availableCount} available` : 'Unavailable'}
                            </small>
                          </div>
                          {item.id === 'paddles' || item.id === 'ballPacks' ? (
                            <button
                              type="button"
                              className="staff-request-add-button"
                              disabled={!item.available || availableCount === 0 || item.count > 0}
                              onClick={() => adjustStaffRequestEquipment(item.id, 1)}
                            >
                              {item.count > 0 ? 'Added' : 'Add'}
                            </button>
                          ) : (
                            <div className="staff-request-equipment-actions">
                              {selectedStaffRequest.slots.map((slot) => {
                                const slotKey =
                                  item.id === 'trainingKits' ? 'trainingKitSlots' : 'ballMachineSlots'
                                const assigned =
                                  selectedStaffRequest.extras?.[slotKey]?.some((itemSlot) =>
                                    sameBookingSlot(itemSlot, slot),
                                  ) ?? false
                                return (
                                  <button
                                    type="button"
                                    key={`${slot.courtId}-${slot.hour}`}
                                    className={assigned ? 'staff-request-slot-selected' : ''}
                                    aria-label={`${assigned ? 'Remove' : 'Assign'} ${item.label} to ${
                                      courts.find((court) => court.id === slot.courtId)?.name ?? 'court'
                                    } ${formatHour(slot.hour)}`}
                                    aria-pressed={assigned}
                                    disabled={
                                      !assigned && (!item.available || availableCount === 0)
                                    }
                                    onClick={() =>
                                      adjustStaffRequestEquipment(item.id, assigned ? -1 : 1, slot)
                                    }
                                  >
                                    {`C${slot.courtId} ${formatClockTime(slot.hour).replace(':00 ', '')}`}
                                  </button>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </section>

                  <div className="staff-request-total">
                    <span>
                      {selectedStaffRequest.slots.length} court-hour
                      {selectedStaffRequest.slots.length === 1 ? '' : 's'} · Court{' '}
                      {formatMoney(selectedStaffRequestCourtTotal)}
                    </span>
                    <strong>{formatMoney(selectedStaffRequest.total)}</strong>
                  </div>

                  <section className="staff-request-payment" aria-label="Payment summary">
                    <div>
                      <small>Total</small>
                      <strong>{formatMoney(selectedStaffRequest.total)}</strong>
                    </div>
                    <div>
                      <small>Received</small>
                      <strong>{formatMoney(selectedPaid)}</strong>
                    </div>
                    <div>
                      <small>Balance due</small>
                      <strong>
                        {formatMoney(Math.max(0, selectedStaffRequest.total - selectedPaid))}
                      </strong>
                    </div>
                    <span>
                      {selectedPaid >= selectedStaffRequest.total
                        ? 'Paid'
                        : selectedPaid > 0
                          ? 'Partially paid'
                          : 'Unpaid'}
                    </span>
                    {selectedPayments.map((entry, index) => (
                      <p className="staff-request-payment-row" key={index}>
                        <span>{entry.method}</span>
                        <strong>{formatMoney(entry.amount)}</strong>
                      </p>
                    ))}
                    {selectedStaffRequest.status === 'Confirmed' && (
                        <div className="staff-request-payment-form">
                          <select
                            aria-label="Payment method"
                            value={paymentMethod}
                            onChange={(event) => setPaymentMethod(event.target.value)}
                          >
                            <option>Cash</option>
                            <option>GCash</option>
                            <option>Bank transfer</option>
                            <option>Other</option>
                          </select>
                          <input
                            aria-label="Payment amount"
                            type="number"
                            min="1"
                            placeholder="Amount"
                            value={paymentAmount}
                            onChange={(event) => setPaymentAmount(event.target.value)}
                          />
                          <input
                            aria-label="Optional reference"
                            placeholder="Optional reference"
                            value={paymentNote}
                            onChange={(event) => setPaymentNote(event.target.value)}
                          />
                          <button
                            type="button"
                            onClick={() => recordStaffPayment(selectedStaffRequest.reference)}
                          >
                            Record payment
                          </button>
                        </div>
                      )}
                  </section>

                  {selectedStaffRequest.status === 'Confirmed' && (
                    <button
                      type="button"
                      className={
                        selectedStaffRequest.checkedIn
                          ? 'staff-request-checkin is-checked'
                          : 'staff-request-checkin'
                      }
                      aria-pressed={selectedStaffRequest.checkedIn ?? false}
                      onClick={() => void toggleBookingCheckIn(selectedStaffRequest)}
                    >
                      {selectedStaffRequest.checkedIn ? 'Checked in' : 'Check in player'}
                    </button>
                  )}

                  {drawerNotice && <p className="staff-request-notice" role="alert">{drawerNotice}</p>}

                  {selectedStaffRequest.status === 'Confirmed' ? (
                    <div className="staff-request-decision-actions">
                      <button type="button" onClick={openReschedule}>
                        Reschedule
                      </button>
                      <button type="button" onClick={() => void cancelStaffBooking()}>
                        Cancel booking
                      </button>
                    </div>
                  ) : selectedStaffRequest.status === 'Pending' ? (
                    <div className="staff-request-decision-actions">
                      <button type="button" onClick={() => resolveStaffRequest('Confirmed')}>
                        Confirm whole request
                      </button>
                      <button type="button" onClick={() => resolveStaffRequest('Declined')}>
                        Decline request
                      </button>
                    </div>
                  ) : null}
                  </>
                  )}
                </aside>
              </div>
            )}
          </section>
        )}

        {page === 'booking' && (
          <>
            <section className="booking-setup">
              <div className="setup-card date-card">
                <div className="step-heading">
                  <span className="step-number">1</span>
                  <div>
                    <h3>Choose a date</h3>
                    <p>Cebu local time (UTC+8)</p>
                  </div>
                </div>
                <label className="field-label" htmlFor="booking-date">BOOKING DATE</label>
                <div className="date-input-row">
                  <input
                    id="booking-date"
                    className="date-input"
                    type="date"
                    min={today}
                    value={date}
                    onChange={(event) => changeDate(event.target.value)}
                  />
                  <div className="rate-summary">
                    <span>Hourly rates for {formatRateDate(date)}</span>
                    <strong>{isWeekend ? 'Weekend rate' : 'Weekday rate'}</strong>
                  </div>
                </div>
              </div>

              <div className="setup-card courts-card">
                <div className="step-heading">
                  <span className="step-number">2</span>
                  <div>
                    <h3>Choose your courts and times</h3>
                    <p>Tap a court to view its schedule. You can choose times on more than one court. Your selections stay in your booking when you switch courts.</p>
                  </div>
                </div>
                <div className="court-list" role="group" aria-label="Choose a court">
                  {courts.map((court) => (
                    <button
                      key={court.id}
                      type="button"
                      className={courtId === court.id ? 'court-option selected-court' : 'court-option'}
                      aria-pressed={courtId === court.id}
                      onClick={() => setCourtId((activeCourtId) => activeCourtId === court.id ? null : court.id)}
                    >
                      <span className="court-info">
                        <strong>{court.name}</strong>
                        <small>{formatMoney(isWeekend ? court.weekendRate : court.weekdayRate)} / hr</small>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {confirmation && (
              <section className="confirmation-card" aria-live="polite">
                <span className="confirmation-icon" aria-hidden="true">✓</span>
                <div className="confirmation-body">
                  <p className="eyebrow">REQUEST SUBMITTED</p>
                  <div className="confirmation-title">
                    <h2>{confirmation.reference}</h2>
                    <span className={`request-status status-${confirmation.status.toLowerCase()}`}>
                      {confirmation.status === 'Pending' ? 'PENDING CONFIRMATION' : confirmation.status.toUpperCase()}
                    </span>
                  </div>
                  <p className="confirmation-message">Request received. The venue will confirm your booking.</p>
                  <div className="confirmation-details">
                    <div className="confirmation-details-head">
                      <div>
                        <p className="eyebrow">BOOKING REFERENCE</p>
                        <strong>{confirmation.reference}</strong>
                      </div>
                      <span className={`request-status status-${confirmation.status.toLowerCase()}`}>
                        {confirmation.status === 'Pending' ? 'PENDING CONFIRMATION' : confirmation.status.toUpperCase()}
                      </span>
                    </div>
                    <p className="confirmation-date">{formatDate(confirmation.date)}</p>
                    {Array.from(new Set(confirmation.slots.map((slot) => slot.courtId))).map((courtId) => {
                      const courtSlots = confirmation.slots
                        .filter((slot) => slot.courtId === courtId)
                        .sort((a, b) => a.hour - b.hour)
                      return (
                        <div className="confirmation-court" key={courtId}>
                          <strong>{courts.find((court) => court.id === courtId)?.name ?? `Court ${courtId}`}</strong>
                          <span>{courtSlots.map((slot) => formatHour(slot.hour)).join(', ')}</span>
                        </div>
                      )
                    })}
                    <div className="confirmation-total">
                      <span>{confirmation.slots.length} court-hour{confirmation.slots.length === 1 ? '' : 's'}</span>
                      <strong>{formatMoney(confirmation.total)}</strong>
                    </div>
                  </div>
                  <div className="confirmation-actions">
                    <button
                      className="button confirmation-copy"
                      type="button"
                      onClick={() => void navigator.clipboard?.writeText(confirmation.reference)}
                    >
                      Copy reference
                    </button>
                  </div>
                </div>
              </section>
            )}

            {showStatusLookup && statusLookupPanel}

              <div className="booking-layout">
                <section className="selection-panel time-panel">
                  <div className="slots-header">
                    <div>
                      <p className="eyebrow">STEP 3</p>
                      <h3>{currentCourt ? `Select times on ${currentCourt.name}` : 'Choose a court to view times'}</h3>
                      <p>
                        {formatDate(date)}
                        {currentCourt && (
                          <> · {formatMoney(isWeekend ? currentCourt.weekendRate : currentCourt.weekdayRate)}/hour</>
                        )}
                      </p>
                    </div>
                    {currentCourt && (
                      <div className="slot-legend" aria-label="Time slot statuses">
                        <span><i className="legend-available" />Available</span>
                        <span><i className="legend-selected" />Selected</span>
                        <span><i className="legend-pending" />Pending</span>
                        <span><i className="legend-booked" />Booked</span>
                        <span><i className="legend-closed" />Closed</span>
                      </div>
                    )}
                  </div>

                  {currentCourt ? (
                    <div className="slot-groups">
                      {(['overnight', 'morning', 'afternoon', 'evening'] as const).map((group) => (
                        <section className="slot-group" key={group}>
                          <h4>{group}<span>{formatHourRange(group)}</span></h4>
                          <div className="slot-grid">
                            {hours[group].map((hour) => {
                              const status = statusFor(hour)
                              const isDisabled = status === 'booked' || status === 'pending' || status === 'closed'
                              return (
                                <button
                                  key={hour}
                                  type="button"
                                  className={`time-slot slot-${status}`}
                                  disabled={isDisabled}
                                  aria-pressed={status === 'selected'}
                                  aria-label={`${formatHour(hour)}: ${status === 'closed' ? 'closed or in the past' : status}`}
                                  onClick={() => toggleSlot(hour)}
                                >
                                  <span>{formatHour(hour)}</span>
                                  <small>{status === 'selected' ? 'Selected' : status === 'closed' ? 'Closed' : status}</small>
                                </button>
                              )
                            })}
                          </div>
                        </section>
                      ))}
                      <p className="overnight-note">
                        <span aria-hidden="true">◷</span>{' '}
                        {courts.every((court) => court.availabilityMode === 'open')
                          ? 'Courts are open 24 hours by default.'
                          : 'Courts follow their configured hours.'}{' '}
                        All times are Cebu local time (UTC+8).
                      </p>
                    </div>
                  ) : (
                    <div className="court-selection-prompt">
                      Select a court above to view its available times.
                    </div>
                  )}
                </section>

                <aside className="summary-panel">
                  <div className="summary-top">
                    <p className="eyebrow">REVIEW BOOKING</p>
                    <h3>Select a time</h3>
                    <p className="summary-date">{formatDate(date)}</p>
                  </div>

                  {selected.length === 0 ? (
                    <div className="empty-selection">
                      <strong>Your selected courts and times will appear here.</strong>
                    </div>
                  ) : (
                    <ul className="selection-list">
                      {selected.map((slot) => {
                        const court = courts.find((item) => item.id === slot.courtId)!
                        return (
                          <li key={`${slot.courtId}-${slot.hour}`}>
                            <span className="selection-time">
                              <strong>{court.name}</strong>
                              <small>{formatHour(slot.hour)}</small>
                            </span>
                            <strong>{formatMoney(slot.rate)}</strong>
                            <button
                              className="remove-slot"
                              type="button"
                              aria-label={`Remove ${court.name} ${formatHour(slot.hour)}`}
                              onClick={() => removeSelectedSlot(slot)}
                            >
                              ×
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  )}

                  <section className="equipment-section" aria-label="Equipment and extras">
                    <div className="equipment-heading">
                      <div>
                        <h4>Equipment and extras</h4>
                        <p>Reserved under the same reference</p>
                      </div>
                      <button
                        className="bundle-button"
                        type="button"
                        aria-pressed={equipment.beginnerBundle}
                        disabled={selected.length === 0}
                        title={selected.length === 0 ? 'Select a court time to add the beginner bundle.' : undefined}
                        onClick={toggleBeginnerBundle}
                      >
                        Beginner bundle · {formatMoney(beginnerBundleRate)} gear
                      </button>
                    </div>
                    <div className="equipment-list">
                      {Object.values(equipmentOptions).map((option) => (
                        <div className="equipment-item" key={option.id}>
                          <div className="equipment-item-copy">
                            <strong>{option.label}</strong>
                            <small>
                              {formatMoney(option.rate)}/{option.unit} · {inventorySettings[option.id].available
                                ? `${option.stock} available`
                                : 'Currently unavailable'}
                            </small>
                          </div>
                          {(option.id === 'paddles' || option.id === 'ballPacks') && (
                            <div className="quantity-control" aria-label={`${option.label} quantity`}>
                              <button
                                type="button"
                                aria-label={`Remove one ${option.label.toLowerCase()}`}
                                disabled={equipment[option.id] === 0}
                                onClick={() => changeEquipmentQuantity(option.id, -1)}
                              >
                                −
                              </button>
                              <span>{equipment[option.id]}</span>
                              <button
                                type="button"
                                aria-label={`Add one ${option.label.toLowerCase()}`}
                                disabled={!inventorySettings[option.id].available || equipment[option.id] >= option.stock}
                                onClick={() => changeEquipmentQuantity(option.id, 1)}
                              >
                                +
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                      {Object.values(hourlyEquipmentOptions).map((option) => {
                        const selectedEquipmentSlots = hourlyEquipment[option.id]
                        return (
                          <div className="equipment-item hourly-equipment-item" key={option.id}>
                            <div className="equipment-item-copy">
                              <strong>{option.label}</strong>
                              <small>
                                {formatMoney(option.rate)}/hour · {inventorySettings[option.id].available
                                  ? `${option.stock} available`
                                  : 'Currently unavailable'}
                              </small>
                            </div>
                            {selected.length > 0 && (
                              <div
                                className="hourly-equipment-slot-list"
                                role="group"
                                aria-label={`${option.label} schedule slots`}
                              >
                                {sortedSelectedSlots.map((slot) => {
                                  const court = courts.find((item) => item.id === slot.courtId)!
                                  const isSelected = selectedEquipmentSlots.some((item) =>
                                    sameBookingSlot(item, slot),
                                  )
                                  const isInUse = !isSelected &&
                                    selectedEquipmentSlots.filter((item) => item.hour === slot.hour).length >= option.stock
                                  const isUnavailable = !inventorySettings[option.id].available && !isSelected
                                  const action = isSelected ? 'Remove' : 'Add'
                                  return (
                                    <button
                                      key={`${slot.courtId}-${slot.hour}`}
                                      type="button"
                                      className={isSelected ? 'hourly-equipment-slot selected' : 'hourly-equipment-slot'}
                                      aria-label={`${action} ${option.label} for ${court.name} ${formatHour(slot.hour)}`}
                                      aria-pressed={isSelected}
                                      disabled={isInUse || isUnavailable}
                                      title={isUnavailable
                                        ? `${option.label} is currently unavailable.`
                                        : isInUse
                                          ? `${option.label} stock is fully assigned during this hour.`
                                        : `${action} ${option.label} for ${court.name} ${formatHour(slot.hour)}`}
                                      onClick={() => toggleHourlyEquipment(option.id, slot)}
                                    >
                                      {formatEquipmentSlotLabel(slot)}
                                    </button>
                                  )
                                })}
                              </div>
                            )}
                            {selectedEquipmentSlots.length > 0 && (
                              <strong className="hourly-equipment-total">
                                {formatMoney(selectedEquipmentSlots.length * option.rate)}
                              </strong>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </section>

                  <div className="quote-breakdown">
                    <div><small>Court charges · {selected.length} court hour{selected.length === 1 ? '' : 's'}</small><strong>{formatMoney(courtTotal)}</strong></div>
                    <div><small>Equipment and extras</small><strong>{formatMoney(equipmentTotal)}</strong></div>
                  </div>

                  <div className="price-total">
                    <span>Grand total</span>
                    <strong>{formatMoney(total)}</strong>
                  </div>

                  <form className="request-form" onSubmit={submitRequest}>
                    <label htmlFor="player-name">Player name</label>
                    <input
                      id="player-name"
                      type="text"
                      placeholder="Your full name"
                      autoComplete="name"
                      required
                      value={playerName}
                      onChange={(event) => setPlayerName(event.target.value)}
                    />
                    <label htmlFor="player-mobile">Mobile number</label>
                    <input
                      id="player-mobile"
                      type="tel"
                      placeholder="09XXXXXXXXX or +639XXXXXXXXX"
                      autoComplete="tel"
                      pattern="[0-9+ .\-]{7,20}"
                      title="Enter a valid phone number."
                      required
                      value={mobile}
                      onChange={(event) => setMobile(event.target.value)}
                    />
                    {bookingError && <p className="lookup-error" role="alert">{bookingError}</p>}
                    <button className="button button-primary submit-button" type="submit" disabled={selected.length === 0 || submitting}>
                      {submitting ? 'Submitting…' : `Request booking · ${formatMoney(total)}`}
                    </button>
                  </form>

                </aside>
              </div>
          </>
        )}

        {(page === 'open-play' || page === 'coaching') && (
          page === 'open-play' ? (
            <section className="utility-page open-play-page">
              <div className="open-play-heading">
                <div>
                  <p className="eyebrow">COME SOLO, PLAY TOGETHER</p>
                  <h2>Open Play</h2>
                </div>
                <p className="open-play-description">
                  Reserve one spot at your skill level. Players rotate between games when the venue uses a rotation.
                </p>
              </div>

              <div className="open-play-date">
                <label htmlFor="session-date">SESSION DATE</label>
                <input
                  id="session-date"
                  type="date"
                  min={today}
                  value={sessionDate}
                  onChange={(event) => setSessionDate(event.target.value)}
                />
              </div>

              <div className="skill-filters" role="group" aria-label="Filter Open Play by skill level">
                {(['All levels', 'Beginner', 'Intermediate', 'Advanced'] as const).map((level) => (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={skill === level}
                    className={skill === level ? 'skill-filter active' : 'skill-filter'}
                    onClick={() => setSkill(level)}
                  >
                    {level}
                  </button>
                ))}
              </div>

              <div className="open-play-sessions">
                {sessionsStatusMessage}
                {sessionsInDate
                  .filter((session) => skill === 'All levels' || session.level === skill)
                  .map((session) => (
                    <article
                      className={sessionOpenId === session.id ? 'open-play-session is-open' : 'open-play-session'}
                      key={session.id}
                    >
                      <p className="session-eyebrow">OPEN PLAY</p>
                      <h3>{session.title}</h3>
                      <p className="session-meta">
                        {formatRateDate(session.date)} · {session.time} · {session.court}
                      </p>
                      <div className="session-tags">
                        <span>{session.level}</span>
                        <span>{formatMoney(session.price)} per player</span>
                        <span className={sessionSpots(session) === 0 ? 'spots-tag full' : 'spots-tag'}>
                          {sessionSpots(session)} spot{sessionSpots(session) === 1 ? '' : 's'} remaining
                        </span>
                      </div>
                      <p className="session-description">{session.description}</p>
                      {renderSessionRegistration(session, 'player')}
                    </article>
                  ))}
              </div>
            </section>
          ) : (
            <section className="utility-page open-play-page coaching-page">
              <div className="open-play-heading">
                <div>
                  <p className="eyebrow">LEARN AND IMPROVE</p>
                  <h2>Coaching</h2>
                </div>
                <p className="open-play-description">
                  Choose a beginner clinic or book a private lesson with a published coach.
                </p>
              </div>

              <div className="open-play-date">
                <label htmlFor="coaching-session-date">SESSION DATE</label>
                <input
                  id="coaching-session-date"
                  type="date"
                  min={today}
                  value={sessionDate}
                  onChange={(event) => setSessionDate(event.target.value)}
                />
              </div>

              <div className="open-play-sessions coaching-sessions">
                {sessionsStatusMessage}
                {sessionsInDate.map((session) => (
                  <article
                    className={sessionOpenId === session.id ? 'open-play-session is-open' : 'open-play-session'}
                    key={session.id}
                  >
                    <p className="session-eyebrow">{session.category === 'clinic' ? 'CLINIC' : 'PRIVATE LESSON'}</p>
                    <h3>{session.title}</h3>
                    <p className="session-meta">
                      {formatRateDate(session.date)} · {session.time} · {session.court}
                    </p>
                    <div className="session-tags">
                      <span>{session.level}</span>
                      <span>{session.coach}</span>
                      <span>{formatMoney(session.price)} per person</span>
                      <span className={sessionSpots(session) === 0 ? 'spots-tag full' : 'spots-tag'}>
                        {sessionSpots(session)} spot{sessionSpots(session) === 1 ? '' : 's'} remaining
                      </span>
                    </div>
                    {renderSessionRegistration(session, 'person')}
                  </article>
                ))}
              </div>
            </section>
          )
        )}
      </main>

      <footer className="site-footer">
        <span>© 2026 {venueProfile.name}</span>
        <span>{courts.every((court) => court.availabilityMode === 'open') ? 'Open 24 hours by default' : 'Court hours vary by schedule'} <span aria-hidden="true">·</span> {venueProfile.location}</span>
      </footer>
    </div>
  )
}

export default App
