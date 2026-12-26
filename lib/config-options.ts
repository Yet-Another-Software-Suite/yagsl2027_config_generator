// Shared with the print worksheet's reference tables - keep these as the only place
// the valid dropdown values are listed, so the interactive form and the printout can
// never drift apart.
export const MOTOR_TYPES = [
  "talonfx_krakenx44",
  "talonfx_krakenx44foc",
  "talonfx_krakenx60",
  "talonfx_krakenx60foc",
  "talonfx_falcon",
  "talonfx_falconfoc",
  "talonfxs_neo",
  "talonfxs_neo2",
  "talonfxs_neo550",
  "talonfxs_vortex",
  "talonfxs_pulsar",
  "sparkmax_neo",
  "sparkmax_neo2",
  "sparkmax_neo550",
  "sparkmax_vortex",
  "sparkmax_pulsar",
  "sparkmax_minion",
  "talonfxs_minion",
  "sparkflex_neo",
  "sparkflex_neo2",
  "sparkflex_neo550",
  "sparkflex_vortex",
  "sparkflex_minion",
  "sparkflex_pulsar",
  "nova_neo",
  "nova_neo2",
  "nova_neo550",
  "nova_vortex",
  "nova_minion",
  "nova_pulsar",
]

// A motor type is "<controller>_<motor>". The form picks the two separately; both lists come from MOTOR_TYPES.
const MOTOR_CONTROLLER_NAMES: Record<string, string> = {
  talonfx: "TalonFX",
  talonfxs: "TalonFXS",
  sparkmax: "SPARK MAX",
  sparkflex: "SPARK Flex",
  nova: "Thrifty Nova",
}

const MOTOR_NAMES: Record<string, string> = {
  krakenx44: "Kraken X44",
  krakenx60: "Kraken X60",
  falcon: "Falcon 500",
  // FOC needs a Phoenix Pro license on the TalonFX.
  krakenx44foc: "Kraken X44 (FOC)",
  krakenx60foc: "Kraken X60 (FOC)",
  falconfoc: "Falcon 500 (FOC)",
  neo: "NEO",
  neo2: "NEO 2.0",
  neo550: "NEO 550",
  vortex: "NEO Vortex",
  pulsar: "Thrifty Pulsar",
  minion: "Minion",
}

export function splitMotorType(motorType: string) {
  const i = motorType.indexOf("_")
  return { controller: motorType.slice(0, i), motor: motorType.slice(i + 1) }
}

/** Motor controllers in MOTOR_TYPES, in the order they first appear. */
export const MOTOR_CONTROLLERS = [...new Set(MOTOR_TYPES.map((type) => splitMotorType(type).controller))]

/** Motors the motor controller drives, in MOTOR_TYPES order. */
export function motorsFor(controller: string) {
  return MOTOR_TYPES.map(splitMotorType)
    .filter((t) => t.controller === controller)
    .map((t) => t.motor)
}

export const motorControllerName = (controller: string) => MOTOR_CONTROLLER_NAMES[controller] ?? controller
export const motorName = (motor: string) => MOTOR_NAMES[motor] ?? motor

// The CANcoder first, as the most common; the Spline Encoder last.
export const ENCODER_TYPES = [
  "cancoder_can",
  "revthroughbore_attached",
  "revthroughbore_dio",
  "canandmag_attached",
  "canandmag_dio",
  "canandmag_can",
  "srxmag_attached",
  "srxmag_analog",
  "andymarkhexbore_attached",
  "andymarkhexbore_dio",
  "andymarkhexbore_analog",
  "andymarkhexbore_can",
  "thrifty_attached",
  "thrifty_analog",
  "analog5v_attached",
  "analog_attached",
  "dutycycle_attached",
  "splineencoder_can",
]

// An encoder type is "<encoder>_<connection>". The form picks the connection, then the encoder; both lists come from
// ENCODER_TYPES. SmartIO takes digital (dio) and analog wiring, so an encoder that has both is listed twice there.
export const ENCODER_CONNECTIONS = [
  { id: "smartio", name: "SmartIO", suffixes: ["dio", "analog"] },
  { id: "attached", name: "Azimuth Motor Controller", suffixes: ["attached"] },
  { id: "can", name: "CAN", suffixes: ["can"] },
]

const ENCODER_NAMES: Record<string, string> = {
  cancoder: "CTRE CANcoder",
  revthroughbore: "REV Through Bore Encoder",
  splineencoder: "REV Spline Encoder",
  canandmag: "Redux Canandmag",
  srxmag: "CTRE Mag Encoder (SRX Mag)",
  andymarkhexbore: "AndyMark Hex Bore Encoder",
  thrifty: "Thrifty Absolute Encoder",
  analog5v: "Generic analog, 5 V",
  analog: "Generic analog, 3.3 V",
  dutycycle: "Generic duty cycle",
}

function splitEncoderType(encoderType: string) {
  const i = encoderType.lastIndexOf("_")
  return { encoder: encoderType.slice(0, i), suffix: encoderType.slice(i + 1) }
}

/** The connection id (from ENCODER_CONNECTIONS) of an encoder type. */
export function encoderConnection(encoderType: string) {
  const { suffix } = splitEncoderType(encoderType)
  return ENCODER_CONNECTIONS.find((c) => c.suffixes.includes(suffix))?.id ?? ENCODER_CONNECTIONS[0].id
}

/** Encoder types on this connection, in ENCODER_TYPES order. */
export function encodersFor(connection: string) {
  return ENCODER_TYPES.filter((type) => encoderConnection(type) === connection)
}

/** The encoder's name, with its wiring when it can be wired to SmartIO both ways. */
export function encoderName(encoderType: string) {
  const { encoder, suffix } = splitEncoderType(encoderType)
  const name = ENCODER_NAMES[encoder] ?? encoder
  const bothWays = ENCODER_TYPES.includes(`${encoder}_dio`) && ENCODER_TYPES.includes(`${encoder}_analog`)
  if (bothWays && suffix === "dio") return `${name} (digital)`
  if (bothWays && suffix === "analog") return `${name} (analog)`
  return name
}

/**
 * The encoder type after switching to another connection: the same encoder if it can be wired that way (digital
 * before analog on SmartIO), else the connection's first encoder.
 */
export function switchEncoderConnection(encoderType: string, connection: string) {
  const { encoder } = splitEncoderType(encoderType)
  const options = encodersFor(connection)
  return options.find((type) => splitEncoderType(type).encoder === encoder) ?? options[0]
}

export const GYRO_TYPES = ["navx3_can", "pigeon2_can", "canandgyro_can", "navx3_usb", "systemcore_internal", "custom"]

// A gyro type is "<gyro>_<connection>", or "custom" for a gyro the robot code supplies. The form picks the connection,
// then the gyro; both lists come from GYRO_TYPES.
export const GYRO_CONNECTIONS = [
  { id: "can", name: "CAN" },
  { id: "usb", name: "USB" },
  { id: "internal", name: "SystemCore" },
  { id: "custom", name: "Custom" },
]

const GYRO_NAMES: Record<string, string> = {
  navx3_can: "Studica NavX3",
  pigeon2_can: "CTRE Pigeon 2.0",
  canandgyro_can: "Redux Canandgyro",
  navx3_usb: "Studica NavX3",
  systemcore_internal: "SystemCore built-in IMU",
  custom: "Your own gyro, set in code",
}

/** The connection id (from GYRO_CONNECTIONS) of a gyro type. */
export function gyroConnection(gyroType: string) {
  return gyroType === "custom" ? "custom" : gyroType.slice(gyroType.lastIndexOf("_") + 1)
}

/** Gyro types on this connection, in GYRO_TYPES order. */
export function gyrosFor(connection: string) {
  return GYRO_TYPES.filter((type) => gyroConnection(type) === connection)
}

/** Systemcore USB ports a USB gyro can plug into: its channel, 0 for USB0. */
export const USB_PORTS = [0, 1, 2, 3]

export const gyroName = (gyroType: string) => GYRO_NAMES[gyroType] ?? gyroType

export const GYRO_AXES = ["yaw", "pitch", "roll"]

export function isNova(motorType: string) {
  return motorType.startsWith("nova_")
}

// CTRE devices can also be on a CANivore, given by its name (or serial number) instead of a CAN bus number.
export function isCTRE(deviceType: string) {
  return /^(talonfx|talonfxs|cancoder|pigeon2)_/.test(deviceType)
}

// YAGSL reads every device's canbus the same way: empty for the Systemcore CAN bus can_s0, or the bus number, such as
// "1" for can_s1 ("5" to "24" are the Motioncore CAN buses can_d0 to can_d19). Only CTRE devices take anything else.
/**
 * The bus number a canbus names with WPILib's CANPort name, as YAGSL reads it: "CAN_S0" to "CAN_S4" are 0 to 4 and
 * "CAN_D0" to "CAN_D19" are 5 to 24. Only the exact enum names count, so "can_s1" isn't one.
 */
export function canPortNameNumber(canbus: string): string | undefined {
  const match = /^CAN_(S|D)(\d{1,2})$/.exec(canbus.trim())
  if (!match) return undefined
  const n = Number(match[2])
  if (String(n) !== match[2]) return undefined
  if (match[1] === "S") return n <= 4 ? String(n) : undefined
  return n <= 19 ? String(n + 5) : undefined
}

export function canbusError(deviceType: string, canbus: string): string | null {
  const value = canbus.trim()
  if (value === "") return null
  if (canPortNameNumber(value) !== undefined) return null
  if (/^\d+$/.test(value)) {
    if (/^0\d/.test(value)) return `Write the bus number without leading zeros, such as "${value.replace(/^0+/, "") || "0"}".`
    if (value.length > 2 || Number(value) > 24) {
      return `CAN bus ${value} does not exist. The Systemcore CAN buses are 0 to 4 (CAN_S0 to CAN_S4), and the Motioncore ones 5 to 24 (CAN_D0 to CAN_D19).`
    }
    return null
  }
  if (isCTRE(deviceType)) return null
  return `Use the CAN bus number or its CANPort name, such as "1" or "CAN_S1" for CAN_S1, or leave it empty for CAN_S0.`
}

/**
 * Whether the azimuth motor controller closes its loop on the module's absolute encoder, as YAGSL does whenever the two
 * are the same vendor's: an encoder plugged into the motor controller, or a CANcoder with a TalonFX. The motor's
 * mechanism position is then the absolute encoder's.
 */
export function sharesEncoderWithMotor(module: { absoluteEncoder: { type: string }; angle: { type: string } }): boolean {
  const encoder = module.absoluteEncoder.type
  const motor = module.angle.type
  // YAMS can't use a SPARK's analog input as its feedback sensor, so the module reads that one itself.
  if (encoder.endsWith("_attached")) return !(motor.startsWith("spark") && encoder.startsWith("analog"))
  return encoder.startsWith("cancoder") && motor.startsWith("talonfx")
}

/** Whether the motor controller has a data port YAGSL reads an absolute encoder through: a SPARK MAX, SPARK Flex or Nova. */
export function hasDataPort(motorType: string) {
  return /^(sparkmax|sparkflex|nova)_/.test(motorType)
}

// Why YAGSL can't use an absolute encoder plugged into this angle motor controller, or null if it can. YAGSL fails at
// startup with these, so the form disables them and the download is refused while a module has one.
export function attachedEncoderError(encoderType: string, angleMotorType: string): string | null {
  if (!encoderType.endsWith("_attached")) return null
  if (!hasDataPort(angleMotorType)) {
    return "Only a SPARK MAX, SPARK Flex or Thrifty Nova angle motor controller reads an absolute encoder plugged into it. Use a CAN or SmartIO absolute encoder instead."
  }
  if (encoderType === "thrifty_attached" && !isNova(angleMotorType)) {
    return "The Thrifty Absolute Encoder only plugs into a Thrifty Nova angle motor controller. Wire it to SmartIO instead."
  }
  if (encoderType === "analog5v_attached" && isNova(angleMotorType)) {
    return "A Thrifty Nova can't read a 5 V analog encoder. Use Generic analog, 3.3 V instead."
  }
  return null
}

// Why YAGSL can't use this absolute encoder gear ratio, or null if it can. The encoder turns X times for each turn of
// the module, and an absolute encoder only reads one rotation, so above 1 it can't tell the module's turns apart.
export function absoluteEncoderGearRatioError(gearRatio: number | undefined): string | null {
  if (gearRatio === undefined) return null
  if (!Number.isFinite(gearRatio) || gearRatio <= 0) return "The gear ratio has to be more than 0."
  if (gearRatio > 1) {
    return "The absolute encoder would turn more than once for each turn of the module, and it only reads one rotation. Use a ratio of 1 or less."
  }
  return null
}

/** Why YAGSL can't use this module's absolute encoder setup, or null if it can. */
export function moduleEncoderError(module: {
  angle: { type: string }
  absoluteEncoder: { type: string }
  absoluteEncoderGearRatio?: number
}): string | null {
  return (
    attachedEncoderError(module.absoluteEncoder.type, module.angle.type) ??
    absoluteEncoderGearRatioError(module.absoluteEncoderGearRatio)
  )
}

/** The modules whose absolute encoder setup YAGSL can't use, each with why. */
export function moduleEncoderErrors(
  modules: Record<
    string,
    { angle: { type: string }; absoluteEncoder: { type: string }; absoluteEncoderGearRatio?: number }
  >,
): string[] {
  return Object.entries(modules).flatMap(([name, module]) => {
    const error = moduleEncoderError(module)
    return error ? [`${name}: ${error}`] : []
  })
}
