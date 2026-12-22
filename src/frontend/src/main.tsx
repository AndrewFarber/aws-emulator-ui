import "./agent"
import "./index.css"

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { RouterProvider } from "@tanstack/react-router"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import { InstanceProvider } from "@/components/instance-provider"
import { ThemeProvider } from "@/components/theme-provider"
import { router } from "@/router"

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: true },
  },
})

const root = document.getElementById("root")
if (!root) {
  throw new Error("no #root element in index.html")
}

createRoot(root).render(
  <StrictMode>
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <InstanceProvider>
          <RouterProvider router={router} />
        </InstanceProvider>
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
)
