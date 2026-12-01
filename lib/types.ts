export interface GyroConfig {
  type: string
  id: number
  canbus: string
  /** Systemcore USB port of a USB gyro (navx3_usb), 0 for USB0. Only written for a USB gyro. */
  channel?: number
}

export interface SwervedriveConfig {
  gyro: GyroConfig
  gyroAxis: "yaw" | "pitch" | "roll"
  gyroInvert: boolean
  /**
   * Slow each module's wheel by the cosine of how far the module still has to turn. YAGSL turns it on when this is
   * left out, so it's only written to turn it off.
   */
  cosineCompensation?: boolean
  modules: string[]
}

export interface MotorConfig {
  type: string
  id: number
  canbus: string
}

export interface AbsoluteEncoderConfig {
  type: string
  id: number
  channel: number
  canbus: string
}

export interface ModuleConfigData {
  drive: MotorConfig
  angle: MotorConfig
  inverted: {
    drive: boolean
    angle: boolean
  }
  absoluteEncoder: AbsoluteEncoderConfig
  absoluteEncoderOffset: number
  absoluteEncoderInverted: boolean
  /** Reduction from the module to the absolute encoder, X in X:1. Left out of the file when it isn't set, which is 1. */
  absoluteEncoderGearRatio?: number
  location: {
    front: number
    left: number
  }
  gearing?: {
    drive: {
      gearRatio: number
      diameter: number
    }
    angle: {
      gearRatio: number
    }
  }
}

export interface PhysicalPropertiesConfig {
  gearing: {
    drive: {
      gearRatio: number
      diameter: number
    }
    angle: {
      gearRatio: number
    }
  }
  statorCurrentLimit?: {
    drive?: number
    angle?: number
  }
}

export interface PIDFPropertiesConfig {
  drive: {
    p: number
    i: number
    d: number
    s?: number
    v?: number
    a?: number
  }
  angle: {
    p: number
    i: number
    d: number
    s?: number
    v?: number
    a?: number
  }
}

export interface ConfigData {
  swervedrive: SwervedriveConfig
  modules: {
    frontleft: ModuleConfigData
    frontright: ModuleConfigData
    backleft: ModuleConfigData
    backright: ModuleConfigData
  }
  physicalproperties: PhysicalPropertiesConfig
  pidfproperties: PIDFPropertiesConfig
}
