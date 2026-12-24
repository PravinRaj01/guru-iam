import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router";
import { AppShell } from "@/components/layout/AppShell";
import { useDevUnlocked } from "@/hooks/useDevUnlocked";
import { lazy, Suspense, useEffect } from "react";
import Dashboard from "./pages/Dashboard";
import Auth from "./pages/Auth";
import CheckIn from "./pages/CheckIn";
import Journal from "./pages/Journal";
import Goals from "./pages/Goals";
import CopingTools from "./pages/CopingTools";
import Achievements from "./pages/Achievements";
import Progress from "./pages/Progress";
import Settings from "./pages/Settings";
import Community from "./pages/Community";
import WearableData from "./pages/WearableData";
import AIObservability from "./pages/AIObservability";
import AIAgent from "./pages/AIAgent";
// AICapabilities merged into AIObservability as easter egg
import Install from "./pages/Install";
import Privacy from "./pages/Privacy";
import Terms from "./pages/Terms";
import ConfirmEmail from "./pages/ConfirmEmail";
import ResetPassword from "./pages/ResetPassword";
import { OnboardingWizard } from "./components/OnboardingWizard";
import NotFound from "./pages/NotFound";
import { AdminLayout } from "./layouts/AdminLayout";
import { ChatHeadProvider, useChatHead } from "@/contexts/ChatHeadContext";
import FloatingChatHead from "@/components/chatbot/FloatingChatHead";
import ChatbotDrawer from "@/components/chatbot/ChatbotDrawer";
import { AuthProvider } from "@/contexts/AuthContext";
import { RequireAuth } from "@/components/RequireAuth";

const AdminPanel = lazy(() => import("./pages/AdminPanel"));
const AdminLogin = lazy(() => import("./pages/AdminLogin"));
const AIAnalytics = lazy(() => import("./pages/admin/AIAnalytics"));
const ErrorLogs = lazy(() => import("./pages/admin/ErrorLogs"));
const Interventions = lazy(() => import("./pages/admin/Interventions"));
const UserStats = lazy(() => import("./pages/admin/UserStats"));
const CommunityReports = lazy(() => import("./pages/admin/CommunityReports"));
// Development only: the building blocks in their states (#125). The import is
// dropped from production builds.
const BlocksPreview = import.meta.env.DEV ? lazy(() => import("./pages/dev/BlocksPreview")) : null;

const queryClient = new QueryClient();

const AdminLoader = () => (
  <div className="flex items-center justify-center h-screen">
    <div className="text-center space-y-2">
      <div className="h-8 w-8 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
      <p className="text-sm text-muted-foreground">Loading...</p>
    </div>
  </div>
);

// The one way into the coach from every page (#124): the floating chat head and
// its drawer. The coach page has the full chat already. The drawer can open even
// when a member has hidden the head, for example from a proactive check-in.
const ChatHeadOverlay = () => {
  const location = useLocation();
  const { isEnabled, chatState, setChatState, position } = useChatHead();

  if (location.pathname === "/ai-agent") return null;

  return (
    <>
      {isEnabled && <FloatingChatHead />}
      <ChatbotDrawer state={chatState} onStateChange={setChatState} side={position.side} />
    </>
  );
};

const AppContent = () => {
  const isDevUnlocked = useDevUnlocked();

  // Handle service worker navigation messages from push notifications
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      const handleMessage = (event: MessageEvent) => {
        if (event.data?.type === 'NOTIFICATION_CLICK' && event.data?.url) {
          window.location.href = event.data.url;
        }
      };
      navigator.serviceWorker.addEventListener('message', handleMessage);
      return () => navigator.serviceWorker.removeEventListener('message', handleMessage);
    }
  }, []);

  return (
    <Routes>
      <Route path="/auth" element={<Auth />} />
      <Route path="/onboarding" element={<OnboardingWizard />} />
      <Route path="/install" element={<Install />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route path="/terms" element={<Terms />} />
      {/* Opened from emailed links (#145), signed in or not. */}
      <Route path="/confirm-email" element={<ConfirmEmail />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/admin/login" element={<Suspense fallback={<AdminLoader />}><AdminLogin /></Suspense>} />

      {/* Admin routes */}
      <Route path="/admin" element={<AdminLayout><Suspense fallback={<AdminLoader />}><AdminPanel /></Suspense></AdminLayout>} />
      <Route path="/admin/ai-analytics" element={<AdminLayout><Suspense fallback={<AdminLoader />}><AIAnalytics /></Suspense></AdminLayout>} />
      <Route path="/admin/errors" element={<AdminLayout><Suspense fallback={<AdminLoader />}><ErrorLogs /></Suspense></AdminLayout>} />
      <Route path="/admin/interventions" element={<AdminLayout><Suspense fallback={<AdminLoader />}><Interventions /></Suspense></AdminLayout>} />
      <Route path="/admin/users" element={<AdminLayout><Suspense fallback={<AdminLoader />}><UserStats /></Suspense></AdminLayout>} />
      <Route path="/admin/community" element={<AdminLayout><Suspense fallback={<AdminLoader />}><CommunityReports /></Suspense></AdminLayout>} />

      <Route path="/*" element={
        <RequireAuth>
          <ChatHeadProvider>
            <AppShell>
              <Routes>
                <Route path="/" element={<Dashboard />} />
                <Route path="/check-in" element={<CheckIn />} />
                <Route path="/journal" element={<Journal />} />
                <Route path="/goals" element={<Goals />} />
                <Route path="/coping" element={<CopingTools />} />
                <Route path="/progress" element={<Progress />} />
                <Route path="/achievements" element={<Achievements />} />
                <Route path="/community" element={<Community />} />
                <Route path="/wearables" element={<WearableData />} />
                <Route path="/ai-observability" element={isDevUnlocked ? <AIObservability /> : <Navigate to="/settings" replace />} />
                <Route path="/ai-agent" element={<AIAgent />} />
                {/* AICapabilities merged into AIObservability */}
                <Route path="/settings" element={<Settings />} />
                {BlocksPreview && <Route path="/dev/blocks" element={<Suspense fallback={null}><BlocksPreview /></Suspense>} />}
                <Route path="*" element={<NotFound />} />
              </Routes>
            </AppShell>
            <ChatHeadOverlay />
          </ChatHeadProvider>
        </RequireAuth>
      } />
    </Routes>
  );
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <AuthProvider>
        <BrowserRouter>
          <AppContent />
        </BrowserRouter>
      </AuthProvider>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
