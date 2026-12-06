import { Link } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { AlertCircle } from "lucide-react";
import { useDocumentHead } from "@/lib/useDocumentHead";

export default function NotFound({ locale = "az" }: { locale?: string }) {
  useDocumentHead({ title: "404", noindex: true });

  return (
    <div className="min-h-[60vh] w-full flex items-center justify-center px-4 py-16">
      <Card className="w-full max-w-md">
        <CardContent className="pt-6 text-center space-y-4">
          <AlertCircle className="h-10 w-10 text-destructive mx-auto" />
          <h1 className="text-2xl font-bold">404</h1>
          <Link href={`/${locale}`} className="inline-block text-sm text-primary hover:underline">
            ← {locale.toUpperCase()}
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
