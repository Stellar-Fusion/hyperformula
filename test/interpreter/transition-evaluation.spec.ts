import {ErrorType, HyperFormula} from '../../src'
import {Config} from '../../src/Config'
import {ErrorMessage} from '../../src/error-message'
import {ExpectedValueOfTypeError} from '../../src/errors'
import {adr, detailedError} from '../testUtils'

const flagged = (formula: string, extra: Record<string, unknown> = {}) => {
  const engine = HyperFormula.buildFromSheets(
    {Flagged: [[formula, '--']], Plain: [['--']]},
    {licenseKey: 'gpl-v3', transitionEvaluationSheets: ['Flagged'], ...extra}
  )
  return engine.getCellValue(adr('A1', engine.getSheetId('Flagged')))
}

describe('transitionEvaluationSheets', () => {
  describe('text operands become 0 on a flagged sheet', () => {
    it.each([
      ['="--"*5', 0],
      ['="--"/2', 0],
      ['="--"^2', 0],
      ['=-"--"', 0],
      ['="--"%', 0],
      ['="--"+1', 1],
      ['=1-"--"', 1],
      ['="5"+1', 1],
      ['="10%"+0', 0],
      ['="1/2/2020"+0', 0],
      ['=" 7 "*1', 0],
      ['=B1*5', 0],
      ['=TRUE()+1', 2],
    ])('%s -> %s', (formula, expected) => {
      expect(flagged(formula)).toBe(expected)
    })

    it('treats the empty string produced by a formula as 0', () => {
      const engine = HyperFormula.buildFromSheets(
        {Flagged: [['=""', '=A1*5']]},
        {licenseKey: 'gpl-v3', transitionEvaluationSheets: ['Flagged']}
      )

      expect(engine.getCellValue(adr('B1'))).toBe(0)
    })

    it('treats a blank cell as 0', () => {
      expect(flagged('=D5*5')).toBe(0)
    })

    it('keeps division by zero an error, as for any zero divisor', () => {
      expect(flagged('=2/"--"')).toEqualError(detailedError(ErrorType.DIV_BY_ZERO))
    })

    it('still propagates errors', () => {
      expect(flagged('=NA()*1')).toEqualError(detailedError(ErrorType.NA))
    })

    it('lets IFERROR see the transitioned result', () => {
      expect(flagged('=IFERROR(B1*5,"x")')).toBe(0)
    })

    it('maps each string element of an array operand', () => {
      const engine = HyperFormula.buildFromSheets(
        {Flagged: [['--', '=A1*{1,2}']]},
        {licenseKey: 'gpl-v3', useArrayArithmetic: true, transitionEvaluationSheets: ['Flagged']}
      )

      expect(engine.getCellValue(adr('B1'))).toBe(0)
      expect(engine.getCellValue(adr('C1'))).toBe(0)
    })

    it('maps string elements of a range operand', () => {
      const engine = HyperFormula.buildFromSheets(
        {Flagged: [['--', 3, '=A1:B1*2']]},
        {licenseKey: 'gpl-v3', useArrayArithmetic: true, transitionEvaluationSheets: ['Flagged']}
      )

      expect(engine.getCellValue(adr('C1'))).toBe(0)
      expect(engine.getCellValue(adr('D1'))).toBe(6)
    })
  })

  describe('the formula sheet decides', () => {
    it('flagged formula reading text from another sheet', () => {
      expect(flagged('=Plain!A1*5')).toBe(0)
    })

    it('plain formula reading text from a flagged sheet', () => {
      const engine = HyperFormula.buildFromSheets(
        {Flagged: [['--']], Plain: [['=Flagged!A1*5']]},
        {licenseKey: 'gpl-v3', transitionEvaluationSheets: ['Flagged']}
      )

      expect(engine.getCellValue(adr('A1', engine.getSheetId('Plain')))).toEqualError(detailedError(ErrorType.VALUE, ErrorMessage.NumberCoercion))
    })
  })

  describe('untouched on a flagged sheet', () => {
    it('unary plus keeps the text', () => {
      expect(flagged('=+"--"')).toBe('--')
    })

    it('comparison is unchanged', () => {
      expect(flagged('="--"=0')).toBe(false)
    })

    it('concatenation is unchanged', () => {
      expect(flagged('="--"&"x"')).toBe('--x')
    })

    it('functions still reject text', () => {
      expect(flagged('=ROUND("--",0)')).toEqualError(detailedError(ErrorType.VALUE, ErrorMessage.NumberCoercion))
    })
  })

  describe('without the option', () => {
    it('numeric text is still coerced', () => {
      const engine = HyperFormula.buildFromArray([['="5"+1']], {licenseKey: 'gpl-v3'})

      expect(engine.getCellValue(adr('A1'))).toBe(6)
    })

    it('other text is still #VALUE!', () => {
      const engine = HyperFormula.buildFromArray([['="--"*5']], {licenseKey: 'gpl-v3'})

      expect(engine.getCellValue(adr('A1'))).toEqualError(detailedError(ErrorType.VALUE, ErrorMessage.NumberCoercion))
    })
  })

  describe('sheet membership', () => {
    it('matches names case-insensitively', () => {
      expect(flagged('="--"*5', {transitionEvaluationSheets: ['flagged']})).toBe(0)
    })

    it('survives a rename of the flagged sheet', () => {
      const engine = HyperFormula.buildFromSheets(
        {Flagged: [['="--"*5']]},
        {licenseKey: 'gpl-v3', transitionEvaluationSheets: ['Flagged']}
      )

      engine.renameSheet(engine.getSheetId('Flagged')!, 'Renamed')

      expect(engine.getCellValue(adr('A1'))).toBe(0)
      engine.setCellContents(adr('A1'), '="--"+2')
      expect(engine.getCellValue(adr('A1'))).toBe(2)
    })

    it('flags a sheet added later under a listed name', () => {
      const engine = HyperFormula.buildFromSheets({Plain: [['x']]}, {licenseKey: 'gpl-v3', transitionEvaluationSheets: ['Flagged']})

      engine.addSheet('Flagged')
      const id = engine.getSheetId('Flagged')!
      engine.setCellContents(adr('A1', id), '="--"*5')

      expect(engine.getCellValue(adr('A1', id))).toBe(0)
    })

    it('does not leave a removed sheet id flagged when the id is reused', () => {
      const engine = HyperFormula.buildFromSheets(
        {Plain: [['x']], Flagged: [['x']]},
        {licenseKey: 'gpl-v3', transitionEvaluationSheets: ['Flagged']}
      )
      engine.removeSheet(engine.getSheetId('Flagged')!)

      engine.addSheet('Other')
      const id = engine.getSheetId('Other')!
      engine.setCellContents(adr('A1', id), '="--"*5')

      expect(engine.getCellValue(adr('A1', id))).toEqualError(detailedError(ErrorType.VALUE, ErrorMessage.NumberCoercion))
    })
  })

  describe('membership across engine rebuilds and undo', () => {
    const build = () => HyperFormula.buildFromSheets(
      {Flagged: [['="--"*5']], Plain: [['="--"*5']]},
      {licenseKey: 'gpl-v3', transitionEvaluationSheets: ['Flagged']}
    )

    it('a renamed flagged sheet stays flagged after rebuildAndRecalculate', () => {
      const engine = build()
      engine.renameSheet(engine.getSheetId('Flagged')!, 'Renamed')

      engine.rebuildAndRecalculate()

      expect(engine.getCellValue(adr('A1', engine.getSheetId('Renamed')))).toBe(0)
    })

    it('an unflagged sheet renamed to a listed name stays unflagged after a rebuild', () => {
      const engine = build()
      engine.renameSheet(engine.getSheetId('Flagged')!, 'Renamed')
      engine.renameSheet(engine.getSheetId('Plain')!, 'Flagged')

      engine.rebuildAndRecalculate()

      expect(engine.getCellValue(adr('A1', engine.getSheetId('Flagged')))).toEqualError(detailedError(ErrorType.VALUE, ErrorMessage.NumberCoercion))
      expect(engine.getCellValue(adr('A1', engine.getSheetId('Renamed')))).toBe(0)
    })

    it('a listed name with no sheet yet survives a rebuild', () => {
      const engine = HyperFormula.buildFromSheets({Plain: [['x']]}, {licenseKey: 'gpl-v3', transitionEvaluationSheets: ['Later']})

      engine.rebuildAndRecalculate()
      engine.addSheet('Later')
      const id = engine.getSheetId('Later')!
      engine.setCellContents(adr('A1', id), '="--"*5')

      expect(engine.getCellValue(adr('A1', id))).toBe(0)
    })

    it('updateConfig with an explicit list moves the flag', () => {
      const engine = build()

      engine.updateConfig({transitionEvaluationSheets: ['Plain']})

      expect(engine.getCellValue(adr('A1', engine.getSheetId('Plain')))).toBe(0)
      expect(engine.getCellValue(adr('A1', engine.getSheetId('Flagged')))).toEqualError(detailedError(ErrorType.VALUE, ErrorMessage.NumberCoercion))
    })

    it('undoing the removal of a renamed flagged sheet restores the flag', () => {
      // the flagged sheet is last, because undoing the removal of a non-last sheet restores it under a new id
      const engine = HyperFormula.buildFromSheets(
        {Plain: [['x']], Flagged: [['="--"*5']]},
        {licenseKey: 'gpl-v3', transitionEvaluationSheets: ['Flagged']}
      )
      const id = engine.getSheetId('Flagged')!
      engine.renameSheet(id, 'Renamed')
      engine.removeSheet(id)

      engine.undo()

      expect(engine.getCellValue(adr('A1', engine.getSheetId('Renamed')))).toBe(0)
    })
  })

  describe('config', () => {
    it('defaults to an empty list', () => {
      expect(new Config().transitionEvaluationSheets).toEqual([])
    })

    it('rejects a non-array value', () => {
      expect(() => new Config({transitionEvaluationSheets: 'Flagged' as unknown as string[]})).toThrow(new ExpectedValueOfTypeError('array', 'transitionEvaluationSheets'))
    })
  })
})
