// Fixed native Windows maintenance helper. No shell, download, or external script.
// Source candidate only: sign and pin the compiled release before installation.
using System;
using System.IO;
using System.IO.Compression;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text.RegularExpressions;

internal static class MaintenanceBrowserHelper {
 const long MB=1024L*1024L;
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
 struct TrustFile { public uint Size; public IntPtr Path,File,Subject; }
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
 struct TrustData {
  public uint Size; public IntPtr Policy,Client; public uint Ui,Revocation,Choice;
  public IntPtr File; public uint StateAction; public IntPtr StateData,Url; public uint Flags,UiContext; public IntPtr SignatureSettings;
 }
 [DllImport("wintrust.dll",ExactSpelling=true,PreserveSig=true)]
 static extern int WinVerifyTrust(IntPtr hwnd,ref Guid action,ref TrustData data);
 static void Require(bool ok){if(!ok)throw new InvalidDataException("MAINTENANCE_HELPER_DENIED");}
 static string PathFull(string p){Require(!String.IsNullOrEmpty(p)&&Path.IsPathRooted(p)&&!p.StartsWith(@"\\",StringComparison.Ordinal));return Path.GetFullPath(p);}
 static void Plain(string p,bool directory){
  p=PathFull(p);var attrs=File.GetAttributes(p);
  Require((attrs&FileAttributes.ReparsePoint)==0&&((attrs&FileAttributes.Directory)!=0)==directory);
  string parent=Path.GetDirectoryName(p);
  while(!String.IsNullOrEmpty(parent)){attrs=File.GetAttributes(parent);Require((attrs&FileAttributes.ReparsePoint)==0&&(attrs&FileAttributes.Directory)!=0);parent=Path.GetDirectoryName(parent);}
 }
 static void TrustedGoogle(string p,string name,string version){
  Plain(p,false);Require(String.Equals(Path.GetFileName(p),name,StringComparison.OrdinalIgnoreCase));
  var action=new Guid("00AAC56B-CD44-11D0-8CC2-00C04FC295EE");
  IntPtr str=Marshal.StringToCoTaskMemUni(p),file=Marshal.AllocHGlobal(Marshal.SizeOf(typeof(TrustFile)));
  var info=new TrustFile{Size=(uint)Marshal.SizeOf(typeof(TrustFile)),Path=str};
  Marshal.StructureToPtr(info,file,false);
  var data=new TrustData{Size=(uint)Marshal.SizeOf(typeof(TrustData)),Ui=2,Revocation=1,Choice=1,File=file,StateAction=1,Flags=0x80};
  try{
   Require(WinVerifyTrust(new IntPtr(-1),ref action,ref data)==0);
   using(var cert=new X509Certificate2(X509Certificate.CreateFromSignedFile(p))){
    Require(cert.GetNameInfo(X509NameType.SimpleName,false)=="Google LLC");
    string subject=cert.SubjectName.Decode(X500DistinguishedNameFlags.UseNewLines);
    Require(Regex.IsMatch(subject,@"(?m)^O=Google LLC\r?$"));
   }
   if(!String.IsNullOrEmpty(version))Require(FileVersionInfo.GetVersionInfo(p).ProductVersion==version);
  }finally{data.StateAction=2;WinVerifyTrust(new IntPtr(-1),ref action,ref data);Marshal.FreeHGlobal(file);Marshal.FreeCoTaskMem(str);}
 }
 static string Sha(Stream f){using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(f)).Replace("-","").ToLowerInvariant();}
 static bool SafePart(string s){
  return Regex.IsMatch(s,@"^[A-Za-z0-9_. -]+$")&&s!="."&&s!=".."&&!s.StartsWith(" ")&&!s.EndsWith(" ")&&!s.EndsWith(".")&&!Regex.IsMatch(s,@"^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)",RegexOptions.IgnoreCase);
 }
 sealed class Entry { public ZipArchiveEntry Zip;public string Target;public bool Directory; }
 static void Stage(string browser,string archive,string destination,string expected,string version){
  Require(Regex.IsMatch(expected,@"^[a-f0-9]{64}$")&&Regex.IsMatch(version,@"^[0-9]{1,3}\.[0-9]{1,5}\.[0-9]{1,6}\.[0-9]{1,5}$"));
  var dest=PathFull(destination).TrimEnd('\\');var root=Path.Combine(dest,"chrome-win64");
  Require(String.Equals(archive,Path.Combine(dest,"browser.zip"),StringComparison.OrdinalIgnoreCase)&&String.Equals(browser,Path.Combine(root,"chrome.exe"),StringComparison.OrdinalIgnoreCase));
  Plain(dest,true);Plain(archive,false);Require(Directory.GetFileSystemEntries(dest).Length==1);
  // Deny writes while hashing and extracting the exact same open archive.
  using(var f=new FileStream(archive,FileMode.Open,FileAccess.Read,FileShare.Read)){
   Require(f.Length>0&&f.Length<=300*MB&&Sha(f)==expected);f.Position=0;
   using(var zip=new ZipArchive(f,ZipArchiveMode.Read,false)){
    Require(zip.Entries.Count>=2&&zip.Entries.Count<=10000);
    var seen=new HashSet<string>(StringComparer.OrdinalIgnoreCase);var entries=new List<Entry>();long total=0;
    foreach(var e in zip.Entries){
     string n=e.FullName;Require(n.StartsWith("chrome-win64/",StringComparison.Ordinal)&&!n.Contains("\\")&&n.Length<=240);
     bool dir=n.EndsWith("/",StringComparison.Ordinal);string[] parts=n.TrimEnd('/').Split('/');
     Require(parts.Length>=1&&parts.Length<=12);
     foreach(var part in parts)Require(SafePart(part));
     Require(seen.Add(String.Join("/",parts)));
     int attr=e.ExternalAttributes,kind=(attr>>16)&0xf000;
     Require((attr&0x400)==0&&(kind==0||kind==0x4000||kind==0x8000)&&(kind!=0x4000||dir));
     Require(e.Length>=0&&e.Length<=600*MB&&(!dir||e.Length==0));total+=e.Length;Require(total<=1024*MB);
     string target=Path.GetFullPath(Path.Combine(dest,String.Join("\\",parts)));
     Require(target==root||target.StartsWith(root+"\\",StringComparison.OrdinalIgnoreCase));
     entries.Add(new Entry{Zip=e,Target=target,Directory=dir});
    }
    foreach(var item in entries){
     if(item.Directory){Directory.CreateDirectory(item.Target);Plain(item.Target,true);continue;}
     string parent=Path.GetDirectoryName(item.Target);Directory.CreateDirectory(parent);Plain(parent,true);
     using(var src=item.Zip.Open())using(var output=new FileStream(item.Target,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
      byte[] buf=new byte[65536];long count=0;int n;
      while((n=src.Read(buf,0,buf.Length))>0){count+=n;Require(count<=item.Zip.Length);output.Write(buf,0,n);}
      Require(count==item.Zip.Length);output.Flush(true);
     }
    }
   }
  }
  TrustedGoogle(browser,"chrome.exe",version);TrustedGoogle(Path.Combine(root,"chrome.dll"),"chrome.dll",version);
 }
 static int Main(string[] a){
  try{
   Require(Environment.OSVersion.Platform==PlatformID.Win32NT);
   Require(Environment.UserInteractive&&Process.GetCurrentProcess().SessionId==1);
   if(a.Length==2&&a[0]=="verify"){TrustedGoogle(a[1],"chrome.exe",null);Console.WriteLine("BROWSER_SIGNATURE_PASS");return 0;}
   if(a.Length==6&&a[0]=="stage"){Stage(a[1],a[2],a[3],a[4],a[5]);Console.WriteLine("APPROVED_BROWSER_STAGED");return 0;}
   throw new InvalidDataException();
  }catch{Console.WriteLine("MAINTENANCE_BROWSER_HELPER_DENIED");return 2;}
 }
}
