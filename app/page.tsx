"use client"

import type React from "react"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import Image from "next/image"
import { Card } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Button } from "@/components/ui/button"
import { Upload, Download, ChevronLeft, ChevronRight, BookOpen, MessageCircle, Check } from "lucide-react"
import FileSaver from "file-saver"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { GyroConfig } from "@/components/gyro-config"
import { ModuleConfig } from "@/components/module-config"
import { PhysicalProperties } from "@/components/physical-properties"
import { Separator } from "@/components/ui/separator"
import { DriveAdvancedSection } from "@/components/drive-advanced"
import { PIDFProperties } from "@/components/pidf-properties"
import { CONFIG_FILES, CONFIG_ZIP_NAME, buildZip, uploadZip } from "@/lib/zip-utils"
import { TABS, type Tab, changedTabs } from "@/lib/tab-changes"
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

const TAB_NAMES: Record<Tab, string> = { properties: "Properties", gyro: "Gyro", ...MODULE_NAMES, pidf: "PID/FF" }

/** How long Download Config takes to list the files it packs, so each one can be read. */
const PACKING_MS = 800

/** How long "Saved" shows before the Quick Start Guide opens. */
const SAVED_MS = 900

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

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

  // Tabs that a change made somewhere else just changed, such as the module tabs when picking a module type sets their
  // inversions, or PID/FF when most modules switch motors. They get a dot for a moment, so the change isn't missed.
  const [marked, setMarked] = useState<{ tabs: Tab[]; id: number }>({ tabs: [], id: 0 })
  const previousConfig = useRef(config)
  // An uploaded config marks every tab it changed, including the one that's open.
  const uploaded = useRef(false)
  useEffect(() => {
    const changed = changedTabs(previousConfig.current, config).filter((tab) => uploaded.current || tab !== activeTab)
    previousConfig.current = config
    uploaded.current = false
    if (changed.length > 0) setMarked((m) => ({ tabs: changed, id: m.id + 1 }))
    // Only a config change marks tabs; switching tabs doesn't.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config])
  // Clear the marks once their dots have faded (3 s in globals.css).
  useEffect(() => {
    if (marked.tabs.length === 0) return
    const timer = setTimeout(() => setMarked((m) => ({ ...m, tabs: [] })), 3000)
    return () => clearTimeout(timer)
  }, [marked])

  // Download Config ticks off each file it packs: how many are packed, or null when not downloading.
  const [packed, setPacked] = useState<number | null>(null)
  const [saved, setSaved] = useState(false)

  // The tab panel's top, to bring a new tab into view when Back or Next is pressed at the bottom of a long one.
  const tabsTop = useRef<HTMLDivElement>(null)
  const showTab = (tab: string) => {
    setActiveTab(tab)
    const top = tabsTop.current
    if (top && top.getBoundingClientRect().top < 0) {
      const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      top.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" })
    }
  }

  // Physical properties first, since picking a module type fills in the modules' inversions; PID/FF last.
  const tabs: readonly string[] = TABS
  const currentTabIndex = tabs.indexOf(activeTab)
  const isFirstTab = currentTabIndex === 0
  const isLastTab = currentTabIndex === tabs.length - 1

  const handleNext = () => {
    if (!isLastTab) {
      showTab(tabs[currentTabIndex + 1])
    }
  }

  const handleBack = () => {
    if (!isFirstTab) {
      showTab(tabs[currentTabIndex - 1])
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
      const blob = buildZip(config)
      // Tick off each file while the zip builds, so it's clear what goes into deploy/swerve.
      setSaved(false)
      setPacked(0)
      for (let i = 1; i <= CONFIG_FILES.length; i++) {
        await wait(PACKING_MS / CONFIG_FILES.length)
        setPacked(i)
      }
      FileSaver.saveAs(await blob, CONFIG_ZIP_NAME)
      setSaved(true)
      await wait(SAVED_MS)
      router.push("/guide")
    } catch (error) {
      setPacked(null)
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
      const changed = changedTabs(config, loadedConfig)
      uploaded.current = true
      setConfig(loadedConfig)
      toast({
        title: `Loaded ${file.name}`,
        description:
          changed.length > 0
            ? `It changed ${changed.map((tab) => TAB_NAMES[tab]).join(", ")}. Those tabs are marked.`
            : "It matches what you had, so nothing changed.",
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
            <div ref={tabsTop} className="mb-6 -mx-4 px-4 overflow-x-auto scroll-mt-4">
              <TabsList className="inline-flex w-auto min-w-full">
                {TABS.map((tab) => {
                  const encoderError =
                    tab in MODULE_NAMES ? moduleEncoderError(config.modules[tab as keyof typeof MODULE_NAMES]) : null
                  const isMarked = marked.tabs.includes(tab)
                  return (
                    <TabsTrigger key={tab} value={tab} className="relative whitespace-nowrap" title={encoderError ?? undefined}>
                      {TAB_NAMES[tab]}
                      {encoderError ? (
                        <>
                          <span aria-hidden className="absolute right-1 top-1 h-2 w-2 rounded-full bg-destructive" />
                          <span className="sr-only">(needs a fix)</span>
                        </>
                      ) : (
                        isMarked && (
                          <>
                            <span key={marked.id} aria-hidden className="tab-changed-dot absolute right-1 top-1 h-2 w-2 rounded-full bg-primary" />
                            <span className="sr-only">(just changed)</span>
                          </>
                        )
                      )}
                    </TabsTrigger>
                  )
                })}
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

        <Dialog open={packed !== null}>
          <DialogContent showCloseButton={false} onEscapeKeyDown={(e) => e.preventDefault()} onPointerDownOutside={(e) => e.preventDefault()}>
            <DialogTitle>{saved ? `Saved ${CONFIG_ZIP_NAME}` : "Packing your config"}</DialogTitle>
            <DialogDescription>
              {saved ? "Opening the Quick Start Guide, which shows where to unzip it." : "These files go in src/main/deploy/swerve."}
            </DialogDescription>
            <ul className="space-y-1 font-mono text-sm" aria-live="polite">
              {CONFIG_FILES.map((name, i) => (
                <li key={name} className={packed !== null && i < packed ? "text-foreground" : "text-muted-foreground"}>
                  <Check className={`mr-2 inline h-4 w-4 text-primary ${packed !== null && i < packed ? "" : "invisible"}`} />
                  {name}
                </li>
              ))}
            </ul>
          </DialogContent>
        </Dialog>

        <div className="hidden print:block">
          <ConfigPrintView config={config} />
        </div>
      </main>
      <SiteFooter />
    </div>
  )
}
