import js from '@eslint/js'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['out', 'dist', 'node_modules', 'resources', 'photon-factory-v1.0'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ['tests/**'], rules: { '@typescript-eslint/no-explicit-any': 'off' } }
)
