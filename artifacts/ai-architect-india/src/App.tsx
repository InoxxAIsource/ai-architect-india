import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useEffect } from "react";
import NotFound from "@/pages/not-found";
import Home from "@/pages/home";
import Login from "@/pages/login";
import Workspace from "@/pages/workspace";
import Projects from "@/pages/projects";
import ProjectDetail from "@/pages/project-detail";
import Regulations from "@/pages/regulations";
import SeoHub from "@/pages/seo";
import { ProtectedRoute } from "@/components/protected-route";

const queryClient = new QueryClient();

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/login" component={Login} />
      <Route path="/workspace">
        <ProtectedRoute><Workspace /></ProtectedRoute>
      </Route>
      <Route path="/projects">
        <ProtectedRoute><Projects /></ProtectedRoute>
      </Route>
      <Route path="/projects/:id">
        {(params) => (
          <ProtectedRoute><ProjectDetail /></ProtectedRoute>
        )}
      </Route>
      <Route path="/regulations/:city" component={Regulations} />
      <Route path="/seo" component={SeoHub} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  useEffect(() => {
    document.documentElement.classList.add("dark");
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
