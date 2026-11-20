import { openStartupPage } from './composables/useStartupPage';
import {
  registerEmbeddableComponent,
  registerLayout,
  registerRoute,
  registerSettingTab,
} from "@/plugins";

import CNCPage from "./CNCPage.vue";
import DroPanel from "./components/DroPanel.vue";
import JogPanel from "./components/JogPanel.vue";
import StatusStrip from "./components/StatusStrip.vue";
import CNCLayout from "./layouts/CNCLayout.vue";
import CNCSettings from "./settings/CNCSettings.vue";

registerRoute(CNCPage, {
  Plugins: {
    DWCCNC: {
      icon: "mdi-axis-arrow",
      caption: "CNC Control",
      translated: true,
      path: "/Plugins/DWCCNC",
      pageFill: true,
      order: 10,
    },
  },
});

registerSettingTab({
  key: "dwc-cnc",
  icon: "mdi-axis-arrow",
  caption: "CNC Control",
  translated: true,
  component: CNCSettings,
  order: 70,
});

registerEmbeddableComponent({
  id: "DWCCNC.StatusStrip",
  pluginId: "DWCCNC",
  caption: "CNC status",
  translated: true,
  icon: "mdi-list-status",
  description: "Machine state, workplace, homing, probe and spindle summary",
  component: StatusStrip,
  defaultSize: { w: 12, h: 1 },
  machineMode: "cnc",
});

registerEmbeddableComponent({
  id: "DWCCNC.DRO",
  pluginId: "DWCCNC",
  caption: "CNC DRO",
  translated: true,
  icon: "mdi-axis-arrow-info",
  description: "Work and machine coordinates for visible axes",
  component: DroPanel,
  defaultSize: { w: 5, h: 4 },
  machineMode: "cnc",
});

registerEmbeddableComponent({
  id: "DWCCNC.Jog",
  pluginId: "DWCCNC",
  caption: "CNC jog",
  translated: true,
  icon: "mdi-gamepad-variant-outline",
  description: "Configurable CNC jog controls using the saved machine profile",
  component: JogPanel,
  defaultSize: { w: 5, h: 4 },
  machineMode: "cnc",
});

registerLayout(CNCLayout, {
  id: "dwc-cnc-console",
  caption: "CNC Console",
  takeoverOnFirstLoad: false,
});

openStartupPage();
