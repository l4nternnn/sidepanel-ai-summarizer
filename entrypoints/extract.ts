import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import { extractWebpage } from '../src/lib/extract/webpage';

export default defineUnlistedScript(() => extractWebpage(document));
