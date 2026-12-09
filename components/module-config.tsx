"use client"

import { useState } from "react"

import { Label } from "@/components/ui/label"
import { CanbusField } from "@/components/canbus-field"
import { Input } from "@/components/ui/input"
import { NumberInput } from "@/components/ui/number-input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Checkbox } from "@/components/ui/checkbox"
import { CheckboxField } from "@/components/ui/checkbox-field"
import { Separator } from "@/components/ui/separator"
import type { ModuleConfigData } from "@/lib/types"
import {
  MOTOR_CONTROLLERS,
  ENCODER_CONNECTIONS,
  encoderConnection,
  encoderName,
  encodersFor,
  switchEncoderConnection,
  motorControllerName,
  motorName,
  motorsFor,
  splitMotorType,
  attachedEncoderError,
  absoluteEncoderGearRatioError,
  hasDataPort,
} from "@/lib/config-options"
import { canIdInput, parseCanId, selectAllOnFocus } from "@/lib/select-on-focus"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { ChevronRight } from "lucide-react"
import { type Gearing, GearingInputs, ModulePresetSelects, useModulePreset } from "@/components/gearing-fields"

interface ModuleConfigProps {
  moduleName: string
  config: ModuleConfigData
  /** The gearing from Physical Properties, which a gearing override starts from. */
  sharedGearing: Gearing
  onChange: (config: ModuleConfigData) => void
  /**
   * Only the fields every module needs, without the title, each device's inversion in its own section. Guided Setup
   * uses it.
   */
  compact?: boolean
  /** Inversions greyed out, as while the demo robot has that fault. */
  lockedInversions?: Partial<Record<InversionKey, boolean>>
}

/**
 * A location field whose sign is fixed by the module's corner, shown in front of it: type only the distance. A back
 * module's front is negative, a right module's left is negative.
 */
function SignedNumberInput({
  sign,
  value,
  onValueChange,
  ...props
}: { sign: 1 | -1; value: number; onValueChange: (value: number) => void; "aria-label": string }) {
  return (
    <div className="relative">
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-0 flex w-8 items-center justify-center border-r border-input font-mono text-sm text-muted-foreground"
      >
        {sign > 0 ? "+" : "−"}
      </span>
      <NumberInput
        {...props}
        min={0}
        className="pl-10"
        value={Number.isFinite(value) ? Math.abs(value) : value}
        onValueChange={(v) => onValueChange(sign * Math.abs(v))}
      />
    </div>
  )
}

type InversionKey = "drive" | "angle" | "encoder"

/** One inversion, in its device's section. Greyed out while `locked`, as when the demo robot has that fault. */
function InvertBox({
  id,
  label,
  checked,
  locked,
  onChange,
}: {
  id: string
  label: string
  checked: boolean
  locked?: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <div className="mt-4 grid gap-4 sm:grid-cols-2">
      <div className="space-y-2">
        <Label htmlFor={id}>Direction</Label>
        <CheckboxField id={id} checked={checked} disabled={locked} onCheckedChange={onChange}>
          {label}
        </CheckboxField>
      </div>
      {locked && (
        <p className="self-end pb-2 text-xs text-muted-foreground">The demo robot has this fault. Clear it below.</p>
      )}
    </div>
  )
}

export function ModuleConfig({ moduleName, config, sharedGearing, onChange, compact = false, lockedInversions = {} }: ModuleConfigProps) {
  const isAttached = config.absoluteEncoder.type.endsWith("_attached")
  const usesChannel = config.absoluteEncoder.type.endsWith("_dio") || config.absoluteEncoder.type.endsWith("_analog")
  const showEncoderFields = !isAttached
  const setEncoderType = (type: string) =>
    onChange({ ...config, absoluteEncoder: { ...config.absoluteEncoder, type: type as any } })
  const encoderError = attachedEncoderError(config.absoluteEncoder.type, config.angle.type)

  return (
    <div className="space-y-6">
      {!compact && <h3 className="text-lg font-semibold">{moduleName} Module</h3>}

      {/* Drive Motor */}
      <Section
        title="Drive Motor"
        collapsible={compact}
        summary={config.drive.type ? `${motorControllerName(splitMotorType(config.drive.type).controller)} ${motorName(splitMotorType(config.drive.type).motor)}, CAN ID ${Number.isFinite(config.drive.id) ? config.drive.id : "not set"}` : "Not picked yet"}
      >
        <div className={compact ? "grid gap-4 sm:grid-cols-2" : "grid gap-4 md:grid-cols-4"}>
          <MotorTypeFields
            motorType={config.drive.type}
            onChange={(type) => onChange({ ...config, drive: { ...config.drive, type: type as any } })}
          />

          <div className="space-y-2">
            <Label>CAN ID</Label>
            <Input
              {...canIdInput}
              {...selectAllOnFocus}
              value={Number.isFinite(config.drive.id) ? config.drive.id : ""}
              onChange={(e) =>
                onChange({
                  ...config,
                  drive: { ...config.drive, id: parseCanId(e.target.value) },
                })
              }
            />
          </div>

          <CanbusField
            deviceType={config.drive.type}
            canbus={config.drive.canbus}
            onChange={(canbus) => onChange({ ...config, drive: { ...config.drive, canbus } })}
          />
        </div>
        {compact && (
          <InvertBox
            id={`${moduleName.toLowerCase().replace(/\s+/g, "-")}-invert-drive`}
            label="Invert the drive motor"
            checked={config.inverted.drive}
            locked={lockedInversions.drive}
            onChange={(drive) => onChange({ ...config, inverted: { ...config.inverted, drive } })}
          />
        )}
      </Section>

      <Separator />

      {/* Angle Motor */}
      <Section
        title="Angle Motor"
        collapsible={compact}
        summary={config.angle.type ? `${motorControllerName(splitMotorType(config.angle.type).controller)} ${motorName(splitMotorType(config.angle.type).motor)}, CAN ID ${Number.isFinite(config.angle.id) ? config.angle.id : "not set"}` : "Not picked yet"}
      >
        <div className={compact ? "grid gap-4 sm:grid-cols-2" : "grid gap-4 md:grid-cols-4"}>
          <MotorTypeFields
            motorType={config.angle.type}
            onChange={(type) => onChange({ ...config, angle: { ...config.angle, type: type as any } })}
          />

          <div className="space-y-2">
            <Label>CAN ID</Label>
            <Input
              {...canIdInput}
              {...selectAllOnFocus}
              value={Number.isFinite(config.angle.id) ? config.angle.id : ""}
              onChange={(e) =>
                onChange({
                  ...config,
                  angle: { ...config.angle, id: parseCanId(e.target.value) },
                })
              }
            />
          </div>

          <CanbusField
            deviceType={config.angle.type}
            canbus={config.angle.canbus}
            onChange={(canbus) => onChange({ ...config, angle: { ...config.angle, canbus } })}
          />
        </div>
        {compact && (
          <InvertBox
            id={`${moduleName.toLowerCase().replace(/\s+/g, "-")}-invert-angle`}
            label="Invert the angle motor"
            checked={config.inverted.angle}
            locked={lockedInversions.angle}
            onChange={(angle) => onChange({ ...config, inverted: { ...config.inverted, angle } })}
          />
        )}
      </Section>

      <Separator />

      {/* Absolute Encoder */}
      <Section
        title="Absolute Encoder"
        collapsible={compact}
        summary={
          config.absoluteEncoder.type
            ? `${encoderName(config.absoluteEncoder.type)}${isAttached ? "" : usesChannel ? `, channel ${config.absoluteEncoder.channel}` : `, CAN ID ${Number.isFinite(config.absoluteEncoder.id) ? config.absoluteEncoder.id : "not set"}`}`
            : "Not picked yet"
        }
        forceOpen={encoderError !== null}
      >
        <div className={compact ? "grid gap-4 sm:grid-cols-2" : "grid gap-4 md:grid-cols-4"}>
          <div className="space-y-2">
            <Label>Connection</Label>
            <Select
              value={config.absoluteEncoder.type ? encoderConnection(config.absoluteEncoder.type) : ""}
              onValueChange={(connection) => setEncoderType(switchEncoderConnection(config.absoluteEncoder.type, connection))}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Pick a connection" />
              </SelectTrigger>
              <SelectContent>
                {ENCODER_CONNECTIONS.map((connection) => (
                  <SelectItem
                    key={connection.id}
                    value={connection.id}
                    disabled={connection.id === "attached" && !hasDataPort(config.angle.type)}
                  >
                    {connection.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Encoder</Label>
            <Select value={config.absoluteEncoder.type} onValueChange={setEncoderType} disabled={!config.absoluteEncoder.type}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Pick an encoder" />
              </SelectTrigger>
              <SelectContent>
                {encodersFor(encoderConnection(config.absoluteEncoder.type)).map((type) => (
                  <SelectItem key={type} value={type} disabled={attachedEncoderError(type, config.angle.type) !== null}>
                    {encoderName(type)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {encoderError && <p className="text-xs text-destructive">{encoderError}</p>}
          </div>

          {showEncoderFields && !usesChannel && (
            <div className="space-y-2">
              <Label>CAN ID</Label>
              <Input
                {...canIdInput}
                {...selectAllOnFocus}
                value={Number.isFinite(config.absoluteEncoder.id) ? config.absoluteEncoder.id : ""}
                onChange={(e) =>
                  onChange({
                    ...config,
                    absoluteEncoder: {
                      ...config.absoluteEncoder,
                      id: parseCanId(e.target.value),
                    },
                  })
                }
              />
            </div>
          )}

          {showEncoderFields && usesChannel && (
            <div className="space-y-2">
              <Label>Channel</Label>
              <Input
                type="number"
                value={Number.isFinite(config.absoluteEncoder.channel) ? config.absoluteEncoder.channel : ""}
                onChange={(e) =>
                  onChange({
                    ...config,
                    absoluteEncoder: {
                      ...config.absoluteEncoder,
                      channel: e.target.value === "" ? Number.NaN : Number(e.target.value),
                    },
                  })
                }
              />
            </div>
          )}

          {showEncoderFields && !usesChannel && (
            <CanbusField
              deviceType={config.absoluteEncoder.type}
              canbus={config.absoluteEncoder.canbus}
              onChange={(canbus) => onChange({ ...config, absoluteEncoder: { ...config.absoluteEncoder, canbus } })}
            />
          )}
        </div>

        {!compact && (
        <div className="grid gap-4 md:grid-cols-2 mt-4">
          <div className="space-y-2">
            <Label>Offset (degrees)</Label>
            <NumberInput
              value={config.absoluteEncoderOffset}
              onValueChange={(absoluteEncoderOffset) => onChange({ ...config, absoluteEncoderOffset })}
            />
          </div>

          <div className="flex items-center space-x-2 pt-8">
            <Checkbox
              checked={config.absoluteEncoderInverted}
              onCheckedChange={(checked) =>
                onChange({
                  ...config,
                  absoluteEncoderInverted: checked as boolean,
                })
              }
            />
            <Label className="cursor-pointer">Invert Encoder</Label>
          </div>
        </div>
        )}
        {compact && (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor={`${moduleName.toLowerCase().replace(/\s+/g, "-")}-offset`}>Offset (degrees)</Label>
              <NumberInput
                id={`${moduleName.toLowerCase().replace(/\s+/g, "-")}-offset`}
                value={config.absoluteEncoderOffset}
                onValueChange={(absoluteEncoderOffset) => onChange({ ...config, absoluteEncoderOffset })}
              />
            </div>
            <p className="self-end pb-2 text-xs text-muted-foreground">
              The absolute encoder&apos;s reading with the wheel facing forwards, bevel gear left. Guided Setup can
              measure it once the robot is running.
            </p>
          </div>
        )}
        {compact && (
          <InvertBox
            id={`${moduleName.toLowerCase().replace(/\s+/g, "-")}-invert-encoder`}
            label="Invert the absolute encoder"
            checked={config.absoluteEncoderInverted}
            locked={lockedInversions.encoder}
            onChange={(absoluteEncoderInverted) => onChange({ ...config, absoluteEncoderInverted })}
          />
        )}
      </Section>

      <Separator />

      {/* Motor Inversions */}
      {!compact && (
      <>
      <div>
        <h4 className="text-sm font-medium mb-3 text-muted-foreground">Motor Inversions</h4>
        <div className="flex gap-6">
          <div className="flex items-center space-x-2">
            <Checkbox
              checked={config.inverted.drive}
              onCheckedChange={(checked) =>
                onChange({
                  ...config,
                  inverted: { ...config.inverted, drive: checked as boolean },
                })
              }
            />
            <Label className="cursor-pointer">Invert Drive</Label>
          </div>

          <div className="flex items-center space-x-2">
            <Checkbox
              checked={config.inverted.angle}
              onCheckedChange={(checked) =>
                onChange({
                  ...config,
                  inverted: { ...config.inverted, angle: checked as boolean },
                })
              }
            />
            <Label className="cursor-pointer">Invert Angle</Label>
          </div>
        </div>
      </div>

      <Separator />
      </>
      )}

      {/* Location */}
      <div>
        <h4 className="text-sm font-medium mb-3 text-muted-foreground">Module Location (inches)</h4>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label>Front</Label>
            {compact ? (
              <SignedNumberInput
                sign={moduleName.startsWith("Front") ? 1 : -1}
                aria-label={`${moduleName} front`}
                value={config.location.front}
                onValueChange={(front) => onChange({ ...config, location: { ...config.location, front } })}
              />
            ) : (
              <NumberInput
                value={config.location.front}
                onValueChange={(front) => onChange({ ...config, location: { ...config.location, front } })}
              />
            )}
          </div>

          <div className="space-y-2">
            <Label>Left</Label>
            {compact ? (
              <SignedNumberInput
                sign={moduleName.endsWith("Left") ? 1 : -1}
                aria-label={`${moduleName} left`}
                value={config.location.left}
                onValueChange={(left) => onChange({ ...config, location: { ...config.location, left } })}
              />
            ) : (
              <NumberInput
                value={config.location.left}
                onValueChange={(left) => onChange({ ...config, location: { ...config.location, left } })}
              />
            )}
          </div>
        </div>
      </div>

      <Separator />

      <AdvancedSection moduleName={moduleName} config={config} sharedGearing={sharedGearing} onChange={onChange} compact={compact} />
    </div>
  )
}

/**
 * A titled group of fields. Collapsible ones start open and show a one-line summary of their values when closed.
 */
function Section({
  title,
  collapsible,
  summary,
  forceOpen = false,
  children,
}: {
  title: string
  collapsible: boolean
  summary: string
  /** Kept open, such as while it holds an error. */
  forceOpen?: boolean
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(true)
  if (!collapsible)
    return (
      <div>
        <h4 className="text-sm font-medium mb-3 text-muted-foreground">{title}</h4>
        {children}
      </div>
    )
  return (
    <Collapsible open={open || forceOpen} onOpenChange={setOpen}>
      <CollapsibleTrigger className="group mb-3 flex w-full items-center gap-2 text-left text-sm font-medium text-muted-foreground hover:text-foreground">
        <ChevronRight className="icon-medium h-4 w-4 shrink-0 motion-safe:transition-transform group-data-[state=open]:rotate-90" aria-hidden="true" />
        {title}
        <span className="truncate font-normal group-data-[state=open]:hidden">{summary}</span>
      </CollapsibleTrigger>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  )
}

/**
 * Settings most robots leave alone, collapsed until opened: the gearing override for a module that isn't the same as
 * the others, and the absolute encoder's gear ratio.
 */
function AdvancedSection({
  moduleName,
  config,
  sharedGearing,
  onChange,
  compact,
}: {
  moduleName: string
  config: ModuleConfigData
  sharedGearing: Gearing
  onChange: (config: ModuleConfigData) => void
  compact: boolean
}) {
  const idPrefix = moduleName.toLowerCase().replace(/\s+/g, "-")
  const overridden = config.gearing !== undefined
  const encoderGeared = config.absoluteEncoderGearRatio !== undefined && config.absoluteEncoderGearRatio !== 1
  const gearRatioError = absoluteEncoderGearRatioError(config.absoluteEncoderGearRatio)
  const [open, setOpen] = useState(false)
  // What's set in here, so it shows while the section is collapsed.
  const advancedNote = [overridden && "gearing overridden", encoderGeared && "encoder gear ratio set"]
    .filter(Boolean)
    .join(", ")
  // Shows the override's module type and configuration; picking one here only changes this module's gearing, so the
  // inversions it would give are left alone.
  const preset = useModulePreset(config.gearing ?? sharedGearing, (gearing) => onChange({ ...config, gearing }))
  return (
    // Stays open while the gear ratio is invalid, so the error shows when the download is refused because of it.
    <Collapsible open={open || gearRatioError !== null} onOpenChange={setOpen}>
      <CollapsibleTrigger className="group flex w-full items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ChevronRight className="icon-medium h-4 w-4 motion-safe:transition-transform group-data-[state=open]:rotate-90" aria-hidden="true" />
        Advanced
        {advancedNote && <span className="font-normal">({advancedNote})</span>}
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-4 space-y-6">
        <div>
          <h4 className="text-sm font-medium mb-3 text-muted-foreground">Gearing Override</h4>
          <div className="flex items-center space-x-2">
            <Checkbox
              id={`${idPrefix}-gearing-override`}
              aria-describedby={`${idPrefix}-gearing-override-description`}
              checked={overridden}
              onCheckedChange={(checked) =>
                onChange({
                  ...config,
                  // Starts from the gearing in Physical Properties, so only what differs needs changing.
                  gearing: checked ? structuredClone(sharedGearing) : undefined,
                })
              }
            />
            <Label htmlFor={`${idPrefix}-gearing-override`} className="cursor-pointer">
              Use different gearing for this module
            </Label>
          </div>
          <p id={`${idPrefix}-gearing-override-description`} className="mt-2 max-w-prose text-sm text-muted-foreground">
            For a module that isn&apos;t the same as the others. This module uses this gearing in place of the one in
            Physical Properties. Picking a module type here doesn&apos;t change the inversions.
          </p>
        </div>

        {config.gearing && (
          <>
            <ModulePresetSelects preset={preset} idPrefix={idPrefix} />
            <GearingInputs
              gearing={config.gearing}
              onChange={(gearing) => onChange({ ...config, gearing })}
              idPrefix={idPrefix}
            />
          </>
        )}

        <Separator />

        <div>
          <h4 className="text-sm font-medium mb-3 text-muted-foreground">Absolute Encoder Gearing</h4>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor={`${idPrefix}-absolute-encoder-gear-ratio`}>Gear Ratio (X:1)</Label>
              <Input
                id={`${idPrefix}-absolute-encoder-gear-ratio`}
                aria-describedby={`${idPrefix}-absolute-encoder-gear-ratio-description`}
                aria-invalid={gearRatioError !== null}
                type="number"
                step="0.01"
                min="0"
                max="1"
                placeholder="1 (default)"
                value={config.absoluteEncoderGearRatio ?? ""}
                onChange={(e) =>
                  onChange({
                    ...config,
                    absoluteEncoderGearRatio: e.target.value === "" ? undefined : Number(e.target.value),
                  })
                }
              />
              <p id={`${idPrefix}-absolute-encoder-gear-ratio-description`} className="text-sm text-muted-foreground">
                How many times the absolute encoder turns for each turn of the module, from more than 0 up to 1. An
                absolute encoder only reads one rotation, so it can&apos;t turn faster than the module. Leave it empty
                when the encoder turns with the module.
              </p>
              {gearRatioError && <p className="text-xs text-destructive">{gearRatioError}</p>}
            </div>
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

/**
 * The motor controller and motor dropdowns, which together make a YAGSL motor type ("sparkmax_neo"). Changing the
 * motor controller keeps the motor if the new one drives it, else picks its first motor.
 */
function MotorTypeFields({ motorType, onChange }: { motorType: string; onChange: (motorType: string) => void }) {
  const { controller, motor } = splitMotorType(motorType)
  const motors = motorsFor(controller)
  return (
    <>
      <div className="space-y-2">
        <Label>Motor Controller</Label>
        <Select
          value={controller}
          onValueChange={(next) => {
            const nextMotors = motorsFor(next)
            onChange(`${next}_${nextMotors.includes(motor) ? motor : nextMotors[0]}`)
          }}
        >
          <SelectTrigger className="w-full">
            <SelectValue placeholder="Pick a controller" />
          </SelectTrigger>
          <SelectContent>
            {MOTOR_CONTROLLERS.map((c) => (
              <SelectItem key={c} value={c}>
                {motorControllerName(c)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        <Label>Motor</Label>
        <Select value={motor} onValueChange={(next) => onChange(`${controller}_${next}`)} disabled={!controller}>
          <SelectTrigger className="w-full">
            <SelectValue placeholder="Pick a motor" />
          </SelectTrigger>
          <SelectContent>
            {motors.map((m) => (
              <SelectItem key={m} value={m}>
                {motorName(m)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </>
  )
}
