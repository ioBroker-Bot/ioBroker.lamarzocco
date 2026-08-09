// The shared ioBroker config: the same rules and formatting every adapter in
// the repository is reviewed against (S0071/S0073). It brings prettier along,
// so formatting is no longer a matter of opinion here.
//
// Note that it pins ESLint 9: eslint-plugin-import, one of its peers, has no
// build for ESLint 10 yet.
import config from '@iobroker/eslint-config';

export default [
    ...config,
    {
        ignores: ['node_modules/**', 'coverage/**', 'admin/lamarzocco.png', 'iobroker-repo.json'],
    },
];
