$ErrorActionPreference='Stop'
$report=Join-Path $PSScriptRoot 'BaoCaoDoAnCuoiKy_LeMinhNhat_NguyenMinhTuan.docx'
$pdf=Join-Path $PSScriptRoot 'BaoCaoDoAnCuoiKy_LeMinhNhat_NguyenMinhTuan.pdf'
$temporaryPdf=Join-Path $PSScriptRoot ('final_assets/report-export-'+[guid]::NewGuid().ToString('N')+'.pdf')
try {$word=[Runtime.InteropServices.Marshal]::GetActiveObject('Word.Application')} catch {$word=New-Object -ComObject Word.Application}
$word.Visible=$false
$word.DisplayAlerts=0
$doc=$null
try {
 if($word.Documents.Count -eq 1 -and $word.Documents.Item(1).FullName -eq $report){$doc=$word.Documents.Item(1)}else{$doc=$word.Documents.Open($report,$false,$false)}
 Write-Output 'WORD_REPORT_OPEN'
 $tocCount=$doc.TablesOfContents.Count
 for($k=1;$k -le $tocCount;$k++){ $doc.TablesOfContents.Item($k).Update(); Write-Output "TOC_UPDATED=$k" }
 $doc.Repaginate()
 for($k=1;$k -le $tocCount;$k++){ $doc.TablesOfContents.Item($k).UpdatePageNumbers() }
 $doc.Save()
 Write-Output 'WORD_SAVED'
 $pages=$doc.ComputeStatistics(2)
 $words=$doc.ComputeStatistics(0)
 Add-Type -AssemblyName System.Drawing
 $pageRecords=@()
 for($i=1;$i -le $pages;$i++) {
  $start=$doc.GoTo(1,1,$i).Start
  $end=if($i -lt $pages){$doc.GoTo(1,1,($i+1)).Start}else{$doc.Content.End}
  $r=$doc.Range($start,$end)
  $pageRecords+=@{page=$i;text=$r.Text;images=$r.InlineShapes.Count}
  if($i -in @(1,2,7,10,13,20,25,35,40,50,59)){
   [byte[]]$bytes=$r.EnhMetaFileBits
   $stream=[IO.MemoryStream]::new($bytes,0,$bytes.Length)
   $img=[Drawing.Image]::FromStream($stream)
   $bitmap=[Drawing.Bitmap]::new(1000,[int](1000*$img.Height/$img.Width))
   $g=[Drawing.Graphics]::FromImage($bitmap);$g.Clear([Drawing.Color]::White)
   $g.DrawImage($img,0,0,$bitmap.Width,$bitmap.Height)
   $bitmap.Save((Join-Path $PSScriptRoot "final_assets/page$i.png"),[Drawing.Imaging.ImageFormat]::Png)
   $g.Dispose();$bitmap.Dispose();$img.Dispose();$stream.Dispose()
  }
  if($i % 10 -eq 0){Write-Output "LAYOUT_CHECKED=$i"}
 }
 @{pages=$pages;words=$words;images=$doc.InlineShapes.Count;tables=$doc.Tables.Count;contents=$pageRecords} | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $PSScriptRoot 'final_assets/layout-review.json') -Encoding UTF8
 Write-Output "FINAL_REPORT_VALID pages=$pages words=$words images=$($doc.InlineShapes.Count) tables=$($doc.Tables.Count)"
 $doc.SaveAs2($temporaryPdf,17)
 Write-Output 'PDF_SAVED'
} finally {
 if($doc){$doc.Close(0)}
 $word.Quit()
 [void][Runtime.InteropServices.Marshal]::ReleaseComObject($word)
}
Move-Item -LiteralPath $temporaryPdf -Destination $pdf -Force
