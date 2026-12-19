import { appShellStyles } from "./app-shell-styles";
import { billingOverlayStyles } from "./billing-overlay-styles";
import { menuTicketStyles } from "./menu-ticket-styles";
import { serviceWorkflowStyles } from "./service-workflow-styles";
import { createThemedStyles } from "./theme";

export { androidStatusBarTopInset } from "./app-style-tokens";
export { useInputColors, usePalette } from "./theme";

export type AppStyles = ReturnType<typeof useAppStyles>;

export const useAppStyles = createThemedStyles((palette) => ({
  ...appShellStyles(palette),
  ...serviceWorkflowStyles(palette),
  ...menuTicketStyles(palette),
  ...billingOverlayStyles(palette),
}));
