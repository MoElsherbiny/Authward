<script lang="ts">
import { NavLink } from '../src'

const SCRIPT_URL = ['javascript', 'alert(1)'].join(':')
</script>

<NavLink href={SCRIPT_URL} label="bad" />
<NavLink href="//evil.com" label="bad2" />
<NavLink href="/sign-up" label="good" />
