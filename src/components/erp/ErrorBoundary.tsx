import React from "react";
import { Button } from "@/components/ui/button";

interface State {
  hasError: boolean;
  message: string;
}

export class ERPErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || "Unexpected application error" };
  }

  override componentDidCatch(error: Error) {
    console.error("ERP ErrorBoundary caught:", error);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-[60vh] items-center justify-center p-6">
          <div className="max-w-lg rounded-lg border bg-card p-6 text-card-foreground">
            <h2 className="text-lg font-semibold">Unable to complete operation</h2>
            <p className="mt-2 text-sm text-muted-foreground break-words">{this.state.message}</p>
            <div className="mt-4 flex gap-2">
              <Button onClick={() => this.setState({ hasError: false, message: "" })}>
                Continue
              </Button>
              <Button variant="outline" onClick={() => window.location.reload()}>
                Reload
              </Button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
