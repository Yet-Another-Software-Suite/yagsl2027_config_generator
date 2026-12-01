"use client"

import type React from "react"

import { useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import Image from "next/image"
import { Card } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Button } from "@/components/ui/button"
import { Upload, Download, ChevronLeft, ChevronRight, BookOpen, MessageCircle } from "lucide-react"
import { GyroConfig } from "@/components/gyro-config"
import { ModuleConfig } from "@/components/module-config"
import { PhysicalProperties } from "@/components/physical-properties"
import { Separator } from "@/components/ui/separator"
import { DriveAdvancedSection } from "@/components/drive-advanced"
import { PIDFProperties } from "@/components/pidf-properties"
import { generateZip, uploadZip } from "@/lib/zip-utils"
import { moduleEncoderError } from "@/lib/config-options"
import { useToast } from "@/hooks/use-toast"
import { ThemeToggle } from "@/components/theme-toggle"
import { PrintButton } from "@/components/print-button"
import { ConfigPrintView } from "@/components/config-print-view"
import { withBasePath } from "@/lib/base-path"
import { SiteFooter } from "@/components/site-footer"
import type { ConfigData, ModuleConfigData } from "@/lib/types"
import { withMotorDefaults } from "@/lib/default-gains"
import { type ModuleInversion, findModuleType, moduleInversion } from "@/lib/module-presets"

const MODULE_NAMES = { frontleft: "Front Left", frontright: "Front Right", backleft: "Back Left", backright: "Back Right" }

/** Every module with the picked module type and configuration's inversions; unchanged when nothing was picked. */
function withInversion(modules: ConfigData["modules"], picked: ModuleInversion | undefined): ConfigData["modules"] {
  // Only picking a module type sets the inversions; other changes to the properties leave them alone.
  if (!picked) return modules
  // An inversion the module type doesn't give is turned off.
  const inversion = picked
  const set = (module: ModuleConfigData) => ({
    ...module,
    inverted: {
      ...module.inverted,
      angle: inversion.angleMotor ?? false,
      drive: inversion.driveMotor ?? false,
    },
    absoluteEncoderInverted: inversion.absoluteEncoder ?? false,
  })
  return {
    frontleft: set(modules.frontleft),
    frontright: set(modules.frontright),
    backleft: set(modules.backleft),
    backright: set(modules.backright),
  }
}

/** The drive or angle motor type most of the modules use (three of the four), if there is one. */
function majorityMotorType(modules: ConfigData["modules"], side: "drive" | "angle"): string | undefined {
  const counts = new Map<string, number>()
  for (const module of Object.values(modules)) {
    counts.set(module[side].type, (counts.get(module[side].type) ?? 0) + 1)
  }
  return [...counts].find(([, count]) => count > Object.keys(modules).length / 2)?.[0]
}

// The form starts with an SDS MK4i L2.
const DEFAULT_MODULE_TYPE = findModuleType("sds-mk4i")!
const DEFAULT_MODULE_CONFIGURATION = DEFAULT_MODULE_TYPE.configurations.find((c) => c.id === "l2")!
const DEFAULT_INVERSION = moduleInversion(DEFAULT_MODULE_TYPE, DEFAULT_MODULE_CONFIGURATION)

export default function Home() {
  const { toast } = useToast()
  const router = useRouter()
  const [activeTab, setActiveTab] = useState("properties")

  const [config, setConfig] = useState<ConfigData>({
    swervedrive: {
      gyro: {
        type: "pigeon2_can",
        id: 0,
        canbus: "",
      },
      gyroAxis: "yaw",
      gyroInvert: false,
      modules: ["frontleft.json", "frontright.json", "backleft.json", "backright.json"],
    },
    modules: {
      frontleft: {
        drive: { type: "sparkmax_neo", id: 1, canbus: "" },
        angle: { type: "sparkmax_neo", id: 2, canbus: "" },
        inverted: { drive: DEFAULT_INVERSION.driveMotor ?? false, angle: DEFAULT_INVERSION.angleMotor ?? false },
        absoluteEncoder: { type: "cancoder_can", id: 3, channel: 0, canbus: "" },
        absoluteEncoderOffset: 0,
        absoluteEncoderInverted: DEFAULT_INVERSION.absoluteEncoder ?? false,
        location: { front: 10, left: 10 },
      },
      frontright: {
        drive: { type: "sparkmax_neo", id: 4, canbus: "" },
        angle: { type: "sparkmax_neo", id: 5, canbus: "" },
        inverted: { drive: DEFAULT_INVERSION.driveMotor ?? false, angle: DEFAULT_INVERSION.angleMotor ?? false },
        absoluteEncoder: { type: "cancoder_can", id: 6, channel: 0, canbus: "" },
        absoluteEncoderOffset: 0,
        absoluteEncoderInverted: DEFAULT_INVERSION.absoluteEncoder ?? false,
        location: { front: 10, left: -10 },
      },
      backleft: {
        drive: { type: "sparkmax_neo", id: 7, canbus: "" },
        angle: { type: "sparkmax_neo", id: 8, canbus: "" },
        inverted: { drive: DEFAULT_INVERSION.driveMotor ?? false, angle: DEFAULT_INVERSION.angleMotor ?? false },
        absoluteEncoder: { type: "cancoder_can", id: 9, channel: 0, canbus: "" },
        absoluteEncoderOffset: 0,
        absoluteEncoderInverted: DEFAULT_INVERSION.absoluteEncoder ?? false,
        location: { front: -10, left: 10 },
      },
      backright: {
        drive: { type: "sparkmax_neo", id: 10, canbus: "" },
        angle: { type: "sparkmax_neo", id: 11, canbus: "" },
        inverted: { drive: DEFAULT_INVERSION.driveMotor ?? false, angle: DEFAULT_INVERSION.angleMotor ?? false },
        absoluteEncoder: { type: "cancoder_can", id: 12, channel: 0, canbus: "" },
        absoluteEncoderOffset: 0,
        absoluteEncoderInverted: DEFAULT_INVERSION.absoluteEncoder ?? false,
        location: { front: -10, left: -10 },
      },
    },
    physicalproperties: {
      gearing: {
        drive: { gearRatio: DEFAULT_MODULE_CONFIGURATION.driveGearRatio, diameter: DEFAULT_MODULE_TYPE.wheelDiameter },
        angle: { gearRatio: DEFAULT_MODULE_TYPE.angleGearRatio },
      },
    },
    // The default PID gains for the default sparkmax_neo modules (lib/default-gains.ts).
    pidfproperties: {
      drive: { p: 1, i: 0, d: 0 },
      angle: { p: 40, i: 0, d: 0.3 },
    },
  })

  // Update one module. The PID gains are shared by every module, so they switch to a motor's defaults only once most
  // modules (three of the four) use that motor, and not if the user has already typed their own.
  const updateModule = (name: keyof ConfigData["modules"], updated: ModuleConfigData) => {
    const modules = { ...config.modules, [name]: updated }
    let pidfproperties = config.pidfproperties
    for (const side of ["drive", "angle"] as const) {
      const before = majorityMotorType(config.modules, side)
      const after = majorityMotorType(modules, side)
      if (after && after !== before) {
        pidfproperties = withMotorDefaults(pidfproperties, side, after)
      }
    }
    setConfig({ ...config, modules, pidfproperties })
  }

  // Physical properties first, since picking a module type fills in the modules' inversions; PID/FF last.
  const tabs = ["properties", "gyro", "frontleft", "frontright", "backleft", "backright", "pidf"]
  const currentTabIndex = tabs.indexOf(activeTab)
  const isFirstTab = currentTabIndex === 0
  const isLastTab = currentTabIndex === tabs.length - 1

  const handleNext = () => {
    if (!isLastTab) {
      setActiveTab(tabs[currentTabIndex + 1])
    }
  }

  const handleBack = () => {
    if (!isFirstTab) {
      setActiveTab(tabs[currentTabIndex - 1])
    }
  }

  const handleDownload = async () => {
    // Don't download an absolute encoder setup YAGSL can't use: an encoder the angle motor controller can't read, or a
    // gear ratio that turns the encoder more than once per module turn.
    const badModules = (["frontleft", "frontright", "backleft", "backright"] as const).filter(
      (name) => moduleEncoderError(config.modules[name]) !== null,
    )
    if (badModules.length > 0) {
      setActiveTab(badModules[0])
      toast({
        title: "Fix the absolute encoder first",
        description: `${badModules.map((name) => MODULE_NAMES[name]).join(", ")}: ${moduleEncoderError(config.modules[badModules[0]])}`,
        variant: "destructive",
      })
      return
    }
    try {
      await generateZip(config)
      router.push("/guide")
    } catch (error) {
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to generate zip",
        variant: "destructive",
      })
    }
  }

  const handleUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return

    try {
      const loadedConfig = await uploadZip(file)
      setConfig(loadedConfig)
      toast({
        title: "Success",
        description: "Configuration loaded successfully",
      })
    } catch (error) {
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to load configuration",
        variant: "destructive",
      })
    }
    event.target.value = ""
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-background">
        <div className="container mx-auto px-4 py-4 md:py-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-3">
              <Image
                src={withBasePath("/yagsl-logo.png")}
                alt="YAGSL logo"
                width={48}
                height={48}
                className="h-10 w-10 md:h-12 md:w-12"
                style={{ imageRendering: "pixelated" }}
              />
              <div>
                <h1 className="font-pixel text-[11px] leading-relaxed text-primary md:text-sm">Swerve Drive Config Generator</h1>
                <p className="mt-1 font-mono text-[11px] uppercase tracking-widest text-muted-foreground md:text-xs">
                  Configure your robot's swerve drive system (YAGSL)
                </p>
              </div>
            </div>
            <div className="flex flex-col-reverse gap-4 sm:flex-row sm:items-center no-print">
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end sm:min-w-0">
                <Button variant="outline" className="w-full sm:w-auto bg-transparent" asChild>
                  <a href="https://discord.gg/yass" target="_blank" rel="noopener noreferrer">
                    <MessageCircle className="h-4 w-4" />
                    Need Help?
                  </a>
                </Button>
                <Button variant="outline" className="w-full sm:w-auto bg-transparent" asChild>
                  <Link href="/guide">
                    <BookOpen className="h-4 w-4" />
                    Quick Start Guide
                  </Link>
                </Button>
                <Button variant="outline" className="w-full sm:w-auto bg-transparent" asChild>
                  <label className="cursor-pointer">
                    <Upload className="h-4 w-4" />
                    Upload Config
                    <input type="file" accept=".zip" onChange={handleUpload} className="hidden" />
                  </label>
                </Button>
                <PrintButton className="w-full sm:w-auto bg-transparent" />
                <Button onClick={handleDownload} className="w-full sm:w-auto">
                  <Download className="h-4 w-4" />
                  Download Config
                </Button>
              </div>
              <div className="flex justify-end sm:justify-start">
                <ThemeToggle />
              </div>
            </div>
          </div>
        </div>
      </header>
      <div className="yass-stripe no-print" aria-hidden />

      <main className="container mx-auto px-4 py-4 md:py-8 print:max-w-none print:p-0">
        <Card className="p-4 md:p-6 no-print">
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <div className="mb-6 -mx-4 px-4 overflow-x-auto">
              <TabsList className="inline-flex w-auto min-w-full">
                <TabsTrigger value="properties" className="whitespace-nowrap">
                  Properties
                </TabsTrigger>
                <TabsTrigger value="gyro" className="whitespace-nowrap">
                  Gyro
                </TabsTrigger>
                <TabsTrigger value="frontleft" className="whitespace-nowrap">
                  Front Left
                </TabsTrigger>
                <TabsTrigger value="frontright" className="whitespace-nowrap">
                  Front Right
                </TabsTrigger>
                <TabsTrigger value="backleft" className="whitespace-nowrap">
                  Back Left
                </TabsTrigger>
                <TabsTrigger value="backright" className="whitespace-nowrap">
                  Back Right
                </TabsTrigger>
                <TabsTrigger value="pidf" className="whitespace-nowrap">
                  PID/FF
                </TabsTrigger>
              </TabsList>
            </div>

            {/* Kept mounted, so it remembers which module type and configuration were picked when values match more than one. */}
            <TabsContent value="properties" forceMount className="data-[state=inactive]:hidden space-y-6">
              <PhysicalProperties
                config={config.physicalproperties}
                onChange={(updated, pickedInversion) =>
                  setConfig({
                    ...config,
                    physicalproperties: updated,
                    modules: withInversion(config.modules, pickedInversion),
                  })
                }
              />
              <Separator />
              <DriveAdvancedSection
                config={config.swervedrive}
                onChange={(updated) => setConfig({ ...config, swervedrive: updated })}
              />
            </TabsContent>

            <TabsContent value="gyro">
              <GyroConfig
                config={config.swervedrive}
                onChange={(updated) => setConfig({ ...config, swervedrive: updated })}
              />
            </TabsContent>

            {/* Kept mounted like Physical Properties, so a gearing override remembers its module type and configuration. */}
            <TabsContent value="frontleft" forceMount className="data-[state=inactive]:hidden">
              <ModuleConfig
                moduleName="Front Left"
                sharedGearing={config.physicalproperties.gearing}
                config={config.modules.frontleft}
                onChange={(updated) => updateModule("frontleft", updated)}
              />
            </TabsContent>

            <TabsContent value="frontright" forceMount className="data-[state=inactive]:hidden">
              <ModuleConfig
                moduleName="Front Right"
                sharedGearing={config.physicalproperties.gearing}
                config={config.modules.frontright}
                onChange={(updated) => updateModule("frontright", updated)}
              />
            </TabsContent>

            <TabsContent value="backleft" forceMount className="data-[state=inactive]:hidden">
              <ModuleConfig
                moduleName="Back Left"
                sharedGearing={config.physicalproperties.gearing}
                config={config.modules.backleft}
                onChange={(updated) => updateModule("backleft", updated)}
              />
            </TabsContent>

            <TabsContent value="backright" forceMount className="data-[state=inactive]:hidden">
              <ModuleConfig
                moduleName="Back Right"
                sharedGearing={config.physicalproperties.gearing}
                config={config.modules.backright}
                onChange={(updated) => updateModule("backright", updated)}
              />
            </TabsContent>

            <TabsContent value="pidf">
              <PIDFProperties
                config={config.pidfproperties}
                onChange={(updated) => setConfig({ ...config, pidfproperties: updated })}
              />
            </TabsContent>

            <div className="flex justify-between items-center gap-4 mt-6 pt-6 border-t border-border no-print">
              <Button
                variant="outline"
                onClick={handleBack}
                disabled={isFirstTab}
                className="flex-1 md:flex-none bg-transparent"
              >
                <ChevronLeft className="h-4 w-4" />
                Back
              </Button>

              <Button onClick={handleNext} disabled={isLastTab} className="flex-1 md:flex-none">
                Next
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </Tabs>
        </Card>

        <div className="hidden print:block">
          <ConfigPrintView config={config} />
        </div>
      </main>
      <SiteFooter />
    </div>
  )
}
