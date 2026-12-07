import { buttonClass } from '@/features/ui/primitives'
import Link from 'next/link'
import { currentLandingPath } from '@/lib/auth/dal'
import { logout } from '@/features/auth/actions'

export default async function NoAccessPage() {
  const landing = await currentLandingPath()

  return (
    <main id="main" className="flex min-h-dvh items-center justify-center px-6">
      <div className="max-w-md text-center">
        <h1 className="text-lg font-semibold">You do not have access to this page</h1>
        <p className="mt-2 text-sm text-muted">
          Your account does not carry the permission this page requires. An
          administrator can change your access level.
        </p>
        <Link
          href={landing}
          className={`mt-6 ${buttonClass('primary', 'lg')}`}
        >
          Back to my work
        </Link>
        {/* Somebody sent here with the wrong account had no way out but to
            clear their cookies. */}
        <form action={logout} className="mt-3">
          <button
            type="submit"
            className="text-sm font-medium text-muted underline underline-offset-2 hover:text-foreground"
          >
            Sign in as someone else
          </button>
        </form>
      </div>
    </main>
  )
}

export const metadata = { title: 'No access' }
